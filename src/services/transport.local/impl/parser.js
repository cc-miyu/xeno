import { coerce } from "../../../lib/errors/index.js";

const NO_OBJ = {};
const NO_LIST = [];

export function textOf(v) {
  if (typeof v === "string") return v;
  if (v == null) return "";
  if (Array.isArray(v)) {
    let out = "";
    for (const part of v) {
      if (typeof part === "string") out += part;
      else if (part && typeof part === "object") out += textOf(part.text ?? part.content ?? "");
    }
    return out;
  }
  if (typeof v === "object") return textOf(v.text ?? v.content ?? "");
  return String(v);
}

function reasoningOf(d) {
  // OpenAI 兼容层的字段并不统一：DeepSeek/GLM 常见 reasoning_content，
  // 也有 provider 直接叫 reasoning / thinking / analysis；只取第一个非空，避免双份。
  const keys = ["reasoning_content", "reasoning", "thinking", "analysis"];
  for (const k of keys) {
    const t = textOf(d && d[k]);
    if (t) return t;
  }
  return "";
}

function usageOf(j) {
  const u = j && j.usage;
  if (!u || typeof u !== "object") return null;
  const det = u.prompt_tokens_details || u.input_tokens_details || {};
  const cached = Number(
    det.cached_tokens
      ?? u.prompt_cache_hit_tokens
      ?? u.cache_read_input_tokens
      ?? 0,
  ) || 0;
  return {
    in: Number(u.prompt_tokens ?? u.input_tokens ?? 0) || 0,
    out: Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0,
    cached,
  };
}

// 把一个 SSE data 负载（已经去掉 "data:"）归一成 Miyu 事件。
// 这样 parseInto 和多行 SSE 累加器共用同一套字段兼容，不在两处各写一遍。
export function parseData(body, calls, out) {
  out.length = 0;
  // 正常帧以 { 开头且远长于 8 字；只有空帧、短帧、前导空白帧才 trim。
  // JSON.parse 自己能吃前后空白，绝大多数帧没必要先整段扫一遍。
  const payload = typeof body === "string" ? body : (body == null ? "" : String(body));
  if (!payload) return true;
  if (payload.length <= 8 || payload.charCodeAt(0) <= 32) {
    const trimmed = payload.trim();
    if (!trimmed) return true;
    if (trimmed === "[DONE]") {
      out.push({ t: "done", finish: "stop" });
      return true;
    }
  }
  let j;
  try {
    j = JSON.parse(payload);
  } catch (e) {
    out.push({ t: "skip", why: "坏行" });
    return false;
  }
  if (j === null || typeof j !== "object") {
    out.push({ t: "skip", why: "不是对象" });
    return false;
  }
  const choices = Array.isArray(j.choices) ? j.choices : NO_LIST;
  if (j.error && !choices.length) {
    const msg = typeof j.error === "string" ? j.error : String((j.error && j.error.message) || "流内报错");
    out.push({ t: "error", err: coerce({ message: msg, status: 0 }, "E_STREAM_CUT") });
    return true;
  }
  const usage = j.usage ? usageOf(j) : null;
  if (usage) out.push({ t: "usage", in: usage.in, out: usage.out, cached: usage.cached });
  const ch = choices[0] || NO_OBJ;
  const finish = ch.finish_reason || j.finish_reason;
  if (finish) out.push({ t: "done", finish: String(finish) });
  const d = ch.delta || ch.message || j.delta || j.message || NO_OBJ;
  // 正文帧占绝大多数；四个 reasoning 字段全不在时直接跳过 reasoningOf，
  // 不再为每帧做四次 textOf。
  const hasThink = d.reasoning_content !== undefined || d.reasoning !== undefined
    || d.thinking !== undefined || d.analysis !== undefined;
  const think = hasThink ? reasoningOf(d) : "";
  if (think) out.push({ t: "think", text: think });
  const text = textOf(d.content ?? ch.text ?? "");
  if (text) out.push({ t: "delta", text });
  const toolCalls = Array.isArray(d.tool_calls) ? d.tool_calls : NO_LIST;
  for (const tc of toolCalls) {
    const slot = mergeToolCall(calls, tc);
    out.push({ t: "tool", index: slot.index, id: slot.id, name: slot.name, args: slot.arguments });
  }
  return true;
}

export function parseInto(raw, calls, out) {
  out.length = 0;
  if (typeof raw !== "string") return out;
  let s = raw;
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  if (!s.startsWith("data:")) return out;
  parseData(s.slice(5), calls, out);
  return out;
}

export function mergeToolCall(calls, tc) {
  const i = typeof tc.index === "number" ? tc.index : calls.length;
  if (!calls[i]) calls[i] = { index: i, id: "", name: "", arguments: "" };
  const slot = calls[i];
  if (tc.id) slot.id = tc.id;
  const f = tc.function || tc.function_call || {};
  const name = f.name || tc.name || "";
  if (name) {
    const cur = slot.name;
    if (!cur) slot.name = name;
    else if (name.startsWith(cur)) slot.name = name;
    else if (cur.length >= name.length && cur.endsWith(name)) slot.name = cur;
    else slot.name = cur + name;
  }
  const rawArgs = f.arguments != null ? f.arguments : tc.arguments;
  if (rawArgs != null) {
    slot.arguments += typeof rawArgs === "string" ? rawArgs : JSON.stringify(rawArgs);
  }
  return slot;
}

// 非流式 JSON 的兜底：有些兼容层会忽略 stream:true，直接回 application/json。
// 返回与 consume 一样的结果形状，让网关/调度器不用分两条代码路径。
export function parseCompletion(j) {
  const choices = Array.isArray(j && j.choices) ? j.choices : [];
  const ch = choices[0] || NO_OBJ;
  const msg = ch.message || ch.delta || (j && j.delta) || (j && j.message) || {};
  const content = textOf(msg.content ?? ch.text ?? "").trim();
  const reasoning = reasoningOf(msg).trim();
  const calls = [];
  const list = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  for (const tc of list) mergeToolCall(calls, tc);
  const usage = usageOf(j) || null;
  const finish = String(ch.finish_reason || (j && j.finish_reason) || (list.length ? "tool_calls" : "stop"));
  return {
    content,
    reasoning,
    tool_calls: calls.filter(Boolean),
    finish,
    usage,
    ttft: 0,
    frames: content || reasoning ? 1 : 0,
    skipped: 0,
  };
}
