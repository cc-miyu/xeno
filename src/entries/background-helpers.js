import * as core from "../core/index.js";
import * as errs from "../lib/errors/index.js";

let confirmBus = null;
let confirmSeq = 0;
const confirms = new Map();

export function rejectConfirms(reason) {
  for (const w of confirms.values()) {
    if (w.timer) core.cancelLater(w.timer);
    w.reject(core.fail("E_CANCEL", { message: reason || "确认被取消" }));
  }
  confirms.clear();
}

// 危险动作的确认是一次跨进程握手：执行器停在这里等，侧栏弹框，用户点确认
// 才继续。没有侧栏、侧栏断开或 60 秒没人点，都按拒绝处理。
export function askConfirm(info) {
  if (!confirmBus) {
    return Promise.reject(core.fail("E_TOOL_FAIL", {
      message: "这一步需要你确认，但当前没有打开的侧栏，先打开 Xeno 侧栏再试",
      needConfirm: true,
    }));
  }
  const id = "cf" + (++confirmSeq).toString(36);
  const bus = confirmBus;
  return new Promise((resolve, reject) => {
    const timer = core.later(60000, () => {
      if (!confirms.has(id)) return;
      confirms.delete(id);
      reject(core.fail("E_TIMEOUT", { message: "确认等了 60 秒没人点，先取消这一步", needConfirm: true }));
    });
    confirms.set(id, { resolve, reject, timer, bus });
    try {
      bus.emit("confirm", {
        id, name: (info && info.name) || "", text: (info && info.text) || "这一步需要确认",
        args: (info && info.args) || "",
      });
    } catch (e) {
      core.cancelLater(timer);
      confirms.delete(id);
      reject(core.fail("E_TOOL_FAIL", { message: "确认请求发不到侧栏", needConfirm: true, cause: e }));
    }
  });
}

export function setConfirmBus(bus) {
  confirmBus = bus;
}

export function resolveConfirm(id, ok) {
  const key = String(id || "");
  const w = confirms.get(key);
  if (!w) return false;
  confirms.delete(key);
  if (w.timer) core.cancelLater(w.timer);
  w.resolve(!!ok);
  return true;
}

// 只拒属于这张面板的确认。两个窗口各开一个侧栏时，B 点停止不能把 A 挂着的
// 确认一起 reject（A 的弹框还在屏幕上，点了也无效），旧面板断开也不能干等 60 秒。
function rejectOfBus(bus, reason) {
  let n = 0;
  for (const [id, w] of confirms) {
    if (w.bus !== bus) continue;
    if (w.timer) core.cancelLater(w.timer);
    confirms.delete(id);
    w.reject(core.fail("E_CANCEL", { message: reason || "确认被取消" }));
    n += 1;
  }
  return n;
}

export function rejectBusConfirms(bus, reason) {
  return rejectOfBus(bus, reason);
}

export function dropBus(bus, reason) {
  const current = confirmBus === bus;
  if (current) confirmBus = null;
  // 不能写成 current || rejectOfBus(...)：短路会让“当前面板断开”时一条都不拒。
  const n = rejectOfBus(bus, reason);
  return current || n > 0;
}

// 输入期预热：计划在 agent.loop 里算，网关只负责发 1 token；失败只回状态，
// 不影响用户继续输入，也不把模型打进冷却。
export async function runPrewarm(host, ready, args) {
  try {
    await ready;
    const plan = host.api("agent.loop").warmPlan(
      String((args && args.text) || ""),
      String((args && args.model) || ""),
    );
    if (!plan) return { ok: false, why: "没有可预热的模型" };
    const models = (Array.isArray(plan.models) ? plan.models : [plan.model]).filter(Boolean).slice(0, 1);
    const req = {
      messages: plan.messages, tools: plan.tools, cacheKey: plan.cacheKey,
      requestMs: 8000, firstByteMs: 8000,
    };
    // 只预热主候选；失败只回状态，不影响输入，也不把模型打进冷却。
    const out = await Promise.allSettled(models.map((model) => host.api("transport.gateway").warm(model, req)));
    const ok = out.filter((x) => x.status === "fulfilled" && x.value && x.value.ok).length;
    return { ok: ok > 0, n: models.length, warmed: ok };
  } catch (e) {
    const err = core.isMiyu(e) ? e : errs.coerce(e);
    return { ok: false, code: err.code, why: errs.presentText(err) };
  }
}
