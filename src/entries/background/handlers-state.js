import { stateOf } from "../background-state.js";
import { runPrewarm, rejectBusConfirms } from "../background-helpers.js";

export function registerState({ bus, host, ready, getCfg, saveCfg, syncOc, getHealth, resolveConfirm, rejectConfirms, isCurrent }) {
  bus.on("state", async () => { await ready; return stateOf(host, getCfg(), getHealth()); });
  bus.on("save", async (args) => {
    await ready;
    const patch = args.patch || args;
    const cfg = getCfg();
    const merged = Object.assign({}, cfg, patch);
    const pr = host.api("model.catalog").pruneLanes(merged, merged.lanes || []);
    if (pr.dropped.length) { merged.lanes = pr.lanes; patch.lanes = pr.lanes; }
    host.api("store.config").assertSavable(merged);
    return saveCfg(patch);
  });
  bus.on("confirm", (args) => {
    if (!resolveConfirm(args && args.id, args && args.ok)) return { ok: false, why: "确认已经过期" };
    return { ok: true };
  });
  bus.on("ocModels", async () => { await ready; return syncOc(); });
  bus.on("probe", async (args) => { await ready; return host.api("transport.gateway").probe(args.model || "", 6000); });
  bus.on("prewarm", (args) => runPrewarm(host, ready, args));
  bus.on("warm", async (args) => {
    await ready;
    const refs = ((args && args.models) || [(args && args.model) || ""]).slice(0, 12);
    const expanded = refs.slice();
    // 预热的不是“池里前两个”，而是用户真正选中的线，以及 route 会拿来抢跑的跨供应商备用。
    for (const ref of refs) {
      try {
        const alt = host.api("model.catalog").next(getCfg(), [ref], false);
        if (alt && !expanded.includes(alt)) expanded.push(alt);
      } catch (e) { /* best-effort：预热失败不影响用户发消息 */ }
    }
    const seen = new Set();
    const jobs = expanded.filter((ref) => { const p = String(ref).split("/")[0]; if (!p || seen.has(p)) return false; seen.add(p); return true; });
    const out = await Promise.allSettled(jobs.map((ref) => host.api("transport.gateway").probe(ref, 5000)));
    return { n: jobs.length, ok: out.filter((x) => x.status === "fulfilled" && x.value).length };
  });
  bus.on("stop", async (args) => {
    if (!isCurrent()) return { stopped: true, n: 0 };
    // 只拒本面板挂着的确认：另一个窗口的确认框还开着，不能替它取消。
    rejectBusConfirms(bus, "用户停掉了这一轮");
    // 带 turnId 只停自己那一轮：超时补发的 stop 不能误杀用户刚发的新消息。
    const id = args && args.turnId;
    const res = id ? host.api("session.turn").stop(id) : host.api("session.turn").stopAll();
    const shot = id ? { stopped: 0 } : host.api("screen.vision").stopAll();
    return { stopped: true, n: res.stopped + shot.stopped };
  });
}
