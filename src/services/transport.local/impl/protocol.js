import { fail } from "../../../core/index.js";

// 本机 OpenCode 老路的协议常量与纯文本处理。
// 这里不碰网络、不碰 timer，transport 只负责把请求接上去。
export const TIMING = {
  silentMs: 6000,
  probeMs: 250,
  pollMs: 200,
  slowMs: 600,
};

export const WATCH = [
  "session.text.started",
  "session.text.delta",
  "session.text.ended",
  "session.reasoning.delta",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.idle",
  "permission.asked",
];

export const trim = (s) => String(s || "").replace(/\/+$/, "");

export function authOf(pw) {
  const p = String(pw || "").replace(/[^\x21-\x7E]/g, "");
  if (!p) throw fail("E_KEY_BAD", { message: "「本机密码」还没填：去 ~/.config/opencode/service.json 把 password 那串抄过来" });
  try {
    return "Basic " + btoa("opencode:" + p);
  } catch (e) {
    throw fail("E_KEY_BAD", { message: "密码里混了非 ASCII 字符，重新复制一遍", cause: e });
  }
}

export function explain(status) {
  if (status === 405) return "老链路没有这个路径（405）：它只支持 /api/*。";
  if (status === 502 || status === 503) return "本机服务这个端点返回 " + status + "：上游没接上，或者这版已经撤了它。不是额度问题，不用等。";
  if (status === 401) return "本机服务要认证（401）：⚙ 里的「本机密码」要和 ~/.config/opencode/service.json 里的 password 一致。";
  if (status === 404) return "本机服务没有这个路径（404）。";
  return "";
}

export function modelBody(id, providerId) {
  return { id: String(id || ""), providerID: String(providerId || "opencode") };
}

export function lastUser(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  for (let i = arr.length - 1; i >= 0; i -= 1) {
    if (arr[i] && arr[i].role === "user") return String(arr[i].content || "");
  }
  return "";
}

export function promptText(messages) {
  const arr = Array.isArray(messages) ? messages : [];
  const sys = arr.filter((m) => m && m.role === "system").map((m) => String(m.content || "")).join("\n").trim();
  const tail = arr.filter((m) => m && m.role !== "system").slice(-10);
  const lines = [];
  for (const m of tail) {
    const who = m.role === "assistant" ? "你" : "我";
    const c = String(m.content || "").trim();
    if (c) lines.push(who + "：" + c);
  }
  if (!sys && lines.length === 1 && lines[0].startsWith("我：")) return lines[0].slice(2);
  const convo = lines.join("\n");
  if (sys && convo) return sys + "\n\n（以下是之前的对话）\n" + convo;
  if (sys) return sys + "\n\n" + lastUser(messages);
  return convo || lastUser(messages);
}
