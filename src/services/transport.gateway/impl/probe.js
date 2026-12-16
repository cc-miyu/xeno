import { nowMs as now } from "../../../core/index.js";

export function createProbe(env) {
  return async function probe(modelId, ms) {
    const rt = env.catalog.route(modelId, env.getCfg());
    if (!rt) return { ok: false, msg: "不在池里" };
    const t0 = now();
    const turn = env.clock.turn({ turnMs: ms || 6000 });
    try {
      const path = rt.kind === "oc" ? "/api/model" : "/models";
      const auth = rt.kind === "oc" ? env.local.authOf(rt.key) : "Bearer " + (rt.key || "");
      const res = await turn.run((signal) => env.fetchImpl(String(rt.base).replace(/\/+$/, "") + path, {
        headers: { Authorization: auth, Accept: "application/json" }, signal,
      }), { hardMs: ms || 6000 });
      return { ok: res.ok, status: res.status, ms: Math.round(now() - t0) };
    } catch (e) {
      return { ok: false, status: 0, msg: String((e && e.message) || e).slice(0, 80) };
    } finally {
      turn.close();
    }
  };
}
