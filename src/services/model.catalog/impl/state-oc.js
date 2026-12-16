import { FREE_IDS, MOD, OC_BLOCKED } from "./providers.js";

export function createOcState({ bust }) {
  const live = { at: 0, models: null };
  function setOcModels(list) {
    const rows = Array.isArray(list) ? list : [];
    if (!rows.length) return 0;
    const out = [];
    const seen = new Set();
    for (const r of rows) {
      const id = String((r && r.id) || "").trim();
      if (!id || seen.has(id)) continue;
      if (OC_BLOCKED.has(id)) continue;
      const free = !!(r && r.free) || /-free(?:$|-)/.test(id) || FREE_IDS.has(id);
      seen.add(id);
      const nm = String((r && r.name) || id).replace(/\s+/g, " ").trim() || id;
      // caps 决定的是“能不能参与工具请求的路由”，不是“会不会发送 tools 参数”。
      // 本机模型参与后会被 prepare 按 rt.kind === "oc" 降级成 legacy 文本协议，
      // 不发送 tools。这里必须带 tools，否则用户在设置里勾了本机模型，
      // 一开口带工具就被 pick 筛掉、换成云端，等于白勾。
      out.push(MOD(id, "本机·" + nm.slice(0, 24), ["chat", "tools"], {
        tier: /^(big-pickle|hy4-flash-free)$/.test(id) && free ? "main" : "speed",
        free,
        blurb: (free ? "免费" : "付费/自定义") + " · 服务端列出",
        ocProvider: String((r && r.providerID) || "opencode"),
      }));
    }
    if (!out.length) return 0;
    live.models = out;
    live.at = Date.now();
    bust();
    return out.length;
  }
  const ocInfo = () => ({ n: live.models ? live.models.length : 0, at: live.at, live: !!live.models });
  function clearOcModels() {
    live.models = null;
    live.at = 0;
    bust();
  }
  return { live, setOcModels, ocInfo, clearOcModels };
}
