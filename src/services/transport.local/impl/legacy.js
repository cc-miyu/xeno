import { legacyChat } from "./legacy/chat.js";

// 老路只依赖注入进来的 fetch / call / locate，不碰目录缓存和协议探测。
export function createLegacy(deps) {
  const { fetchImpl, call, locate } = deps || {};

  async function assistantText(base, auth, sid, signal) {
    const got = await call(base, auth, "/api/session/" + encodeURIComponent(sid) + "/message?type=assistant&order=desc", { signal, stage: "取正文" });
    const rows = Array.isArray(got && got.data) ? got.data : [];
    // 端点已经按 type=assistant 过滤过，但仍然可能只返回用户行；
    // rows[0] 兜底会把用户自己的话当成助手正文，这里只接受 assistant。
    const msg = rows.find((r) => r && r.type === "assistant") || null;
    const parts = (msg && Array.isArray(msg.content)) ? msg.content : [];
    return parts.filter((x) => x && x.type === "text").map((x) => String(x.text || "")).join("");
  }

  async function pullText(base, auth, sid, signal) {
    await call(base, auth, "/api/experimental/session/" + encodeURIComponent(sid) + "/wait", { method: "POST", signal, stage: "等全文" })
      .catch(() => {});
    return assistantText(base, auth, sid, signal);
  }

  const bound = (base, key, req, opt) => legacyChat({ fetchImpl, call, locate }, assistantText, pullText, base, key, req, opt);
  return { legacyChat: bound, assistantText, pullText };
}
