import { fail, later, cancelLater, nowMs as now, cancelReader } from "../../../core/index.js";

export function layerFromError(text) {
  const s = String(text || "");
  if (/tool_stream|tool[_ ]stream|tools?\s+(not\s+)?(supported|allowed)/i.test(s)) return "tool_stream";
  if (/thinking|reason/i.test(s)) return "thinking";
  return "";
}

export const MAX_ERR = 16 * 1024;
const MAX_JSON = 8 * 1024 * 1024;

export async function readCapped(res, cap, signal) {
  if (!res || !res.body) return "";
  const max = Number(cap) > 0 ? Number(cap) : MAX_ERR;
  let reader;
  // 拿不到 reader 说明响应体不可读，这是真失败。原来返回 ""，让"读不到"和"内容为空"
  // 变成同一个值，上游只能猜。现在直接抛，带阶段名。
  try { reader = res.body.getReader(); } catch (e) {
    throw fail("E_NET", { message: "响应体不可读：" + ((e && e.message) || e), stage: "读响应" });
  }
  let out = "";
  const dec = new TextDecoder();
  const aborted = signal ? new Promise((resolve) => {
    if (signal.aborted) { resolve(null); return; }
    signal.addEventListener("abort", () => resolve(null), { once: true });
  }) : null;
  try {
    while (out.length < max) {
      const read = reader.read();
      const part = aborted ? await Promise.race([read, aborted]) : await read;
      if (!part || part.done) break;
      out += dec.decode(part.value, { stream: true });
    }
  } catch (e) { /* best-effort：读错时按原始正文返回，避免把整块错误正文吞进内存 */ }
  cancelReader(reader);
  return out.slice(0, max);
}

export async function looksLikeSse(res) {
  // 有些反代把 text/event-stream 改写成 text/plain；不能凭 content-type 直接
  // 当 JSON 读。克隆一个流看开头，原流不动。
  try {
    if (!res || !res.clone || !res.body) return true;
    const clone = res.clone();
    const rd = clone.body.getReader();
    let timer = 0;
    let settled = false;
    const peek = await new Promise((resolve) => {
      timer = later(3000, () => {
        if (settled) return;
        settled = true;
        cancelReader(rd);
        resolve({ done: true });
      });
      rd.read().then(
        (r) => { if (settled) return; settled = true; cancelLater(timer); resolve(r); },
        () => { if (settled) return; settled = true; cancelLater(timer); resolve({ done: true }); },
      );
    });
    let head = "";
    if (!peek.done && peek.value) head = new TextDecoder().decode(peek.value, { stream: true }).trimStart();
    cancelReader(rd);
    // 判据只对“被改写成 text/plain 的流”生效：帧头短到看不出类型时（慢流可能
    // 第一块只给半个 "d"）宁可当 SSE 读，读失败会走 E_STREAM_CUT 重试；
    // 反过来误判成 JSON 会白读一次、还丢一整个候选。
    if (!head) return true;
    if (head.length < 6 && !/^[{[]/.test(head)) return true;
    return /^(?:data:|event:|id:|retry:|:|\r?\n)/.test(head);
  } catch (e) {
    return true;
  }
}

export function retryAfterMs(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) return 0;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) {
    // RFC 9110：Retry-After 的纯数字单位就是秒。旧逻辑用“小于 1000 按秒、"
    // "否则按毫秒”猜兼容层，会把 Retry-After: 1000 读成 1 秒（实际 1000 秒）。
    // 真实等待另有 8 秒封顶，这里只影响提示文案与退避精度，但口径必须跟规范。
    return n * 1000;
  }
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : 0;
}

export function readError(status, text, retryAfterSec) {
  const raw = String(text || "");
  let j = {};
  try { j = JSON.parse(raw) || {}; } catch (e) { j = {}; }
  const msg = String((j.error && j.error.message) || j.message || raw).slice(0, 160);
  const raMs = retryAfterMs(retryAfterSec) || (Number(j.retry_after_ms) || 0);
  const layer = layerFromError(msg);
  if (status === 401) return fail("E_KEY_BAD", { status, message: msg || "钥匙不对", layer });
  if (status === 403) {
    // 403 不一定是 key 错：OpenRouter 会把内容审核、地区限制、权限不足
    // 都回成 403。只有明确的 key/权限文案才归 E_KEY_BAD；否则别让用户
    // 去重填一把好钥匙。
    if (/content|moderation|safety|policy|blocked|censor|审核|内容|敏感/i.test(msg)) {
      return fail("E_TOOL_FAIL", { status, message: msg || "请求被内容策略拒绝", retryable: false, layer });
    }
    if (/region|country|location|geo|not available|unsupported|地区|区域|不支持/i.test(msg)) {
      return fail("E_NET", { status, message: msg || "当前地区不支持这条线", retryable: false, layer });
    }
    return fail("E_KEY_BAD", { status, message: msg || "钥匙不对", layer });
  }
  if (status === 402) return fail("E_QUOTA", { status, message: msg || "这条线要付费", retryAfterMs: raMs, layer });
  if (status === 429) {
    const quota = /quota|额度|free usage/i.test(msg);
    return fail(quota ? "E_QUOTA" : "E_RATE", { status, message: msg || "限流", retryAfterMs: raMs, layer });
  }
  if (status === 408) return fail("E_TIMEOUT", { status, message: msg || "上游等请求超时", retryAfterMs: raMs });
  if (status === 409 || status === 425) return fail("E_NET", { status, message: msg || "上游暂时冲突", retryAfterMs: raMs });
  if (status === 400) return fail("E_TOOL_FAIL", { status, message: msg || "参数不被接受", layer });
  if (status === 404 || status === 405) return fail("E_NET", { status, message: msg || "这条路径不存在", retryable: false });
  if (status >= 500) return fail("E_NET", { status, message: msg || "上游 " + status, retryAfterMs: raMs });
  return fail("E_TOOL_FAIL", { status, message: msg || "请求失败" });
}

export function bodyOf(rt, req, layers, cfg) {
  const b = { model: rt.id, messages: req.messages || [], stream: true };
  // 能力来自 contracts/providers.json，不在 wire 里认 provider 名字。
  // 只有确认接受 prompt_cache_key 的网关才发；其它网关塞未知字段会挨 400。
  if (rt.streamUsage) {
    // OpenAI 兼容流式默认不保证带 usage；显式要，才能看到 cached_tokens。
    b.stream_options = { include_usage: true };
  }
  if (rt.cacheKey && req.cacheKey) b.prompt_cache_key = String(req.cacheKey) + "-" + rt.id;
  const maxTokens = req.maxTokens !== undefined ? Number(req.maxTokens) : Number(cfg && cfg.maxTokens);
  if (maxTokens > 0) b.max_tokens = maxTokens;
  if (req.temperature !== undefined) b.temperature = req.temperature;
  if (req.tools && req.tools.length) b.tools = req.tools;
  if (rt.force && req.force) {
    // 官方文档支持 required。1.7B 在 thinking 默认开启时仍可能
    // 思考 58 字后 finish=stop；动作首步只做工具选择，关掉思考。
    b.tool_choice = "required";
    b.thinking = { type: "disabled" };
    // 非流 JSON 一次交完整 message，避开 SSE 收尾差异。
    b.stream = false;
  }
  // 智谱 GLM-4.5+ 的 thinking 默认是 enabled。不显式关掉时，免费 flash
  // 会先把一大段 reasoning 藏在 delta.reasoning_content 里，正文迟迟不出，
  // 看起来就像“不是流式”。这里按用户开关明确发 enabled/disabled。
  if (rt.thinking && rt.model && rt.model.think !== "none") {
    b.thinking = { type: layers.some((l) => l.key === "thinking") ? "enabled" : "disabled" };
  }
  for (const l of layers) {
    if (l.key === "tool_stream") b.tool_stream = true;
    if (l.key === "thinking") b.thinking = { type: "enabled" };
  }
  return b;
}

const BODY_CACHE = new WeakMap();
// 对冲的两条线会共享同一个 messages/tools 数组，但 req 对象是各自的克隆。
// 只缓存“数组本身”的序列化片段，再把它嵌回 JSON，避免每个候选都重新遍历整段历史。
const MSG_JSON = new WeakMap();
const TOOL_JSON = new WeakMap();
const MSG_TOKEN = "\u0000miyu-messages\u0000";
const TOOL_TOKEN = "\u0000miyu-tools\u0000";
const jsonOf = (cache, value) => {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const hit = cache.get(value);
  if (hit !== undefined) return hit;
  const text = JSON.stringify(value);
  cache.set(value, text);
  return text;
};
export function bodyTextOf(rt, req, layers, cfg) {
  const key = [
    rt.id || "", rt.prov || "", rt.model ? rt.model.think || "" : "",
    rt.streamUsage ? "u" : "", rt.cacheKey ? "c" : "", rt.thinking ? "t" : "",
    req.maxTokens == null ? "" : req.maxTokens,
    req.temperature == null ? "" : req.temperature,
    req.cacheKey || "",
    req.tools && req.tools.length ? req.tools.length : 0,
    cfg && cfg.maxTokens != null ? cfg.maxTokens : "",
    layers.map((l) => l.key).join(","),
  ].join("\u0001");
  const old = BODY_CACHE.get(req);
  if (old && old.key === key) return old.text;
  const body = bodyOf(rt, req, layers, cfg);
  let text;
  if (Array.isArray(body.messages) && body.messages.length) {
    const msg = jsonOf(MSG_JSON, body.messages);
    const hasTools = Array.isArray(body.tools) && body.tools.length;
    const tools = hasTools ? jsonOf(TOOL_JSON, body.tools) : "";
    const shell = Object.assign({}, body, { messages: MSG_TOKEN });
    if (hasTools) shell.tools = TOOL_TOKEN;
    text = JSON.stringify(shell)
      .replace(JSON.stringify(MSG_TOKEN), () => msg);
    if (hasTools) text = text.replace(JSON.stringify(TOOL_TOKEN), () => tools);
  } else {
    text = JSON.stringify(body);
  }
  BODY_CACHE.set(req, { key, text });
  return text;
}


function shapeResult(got, rt, headersMs, t0, sse) {
  const totalMs = Math.max(0, now() - t0);
  const ttftMs = Number(got.ttft) || 0;
  const content = String(got.content || "").trim();
  const reasoning = String(got.reasoning || "").trim();
  return {
    content,
    reasoning,
    tool_calls: Array.isArray(got.tool_calls) ? got.tool_calls.filter(Boolean) : [],
    finish: got.finish || null,
    usage: got.usage || null,
    cached: Number(got.usage && got.usage.cached) || 0,
    ttft: ttftMs || totalMs,
    frames: Number(got.frames) || 0,
    headersMs: Math.round(headersMs),
    prefillMs: Math.round(Math.max(0, (ttftMs || totalMs) - headersMs)),
    ms: totalMs,
    meta: {
      headersMs: Math.round(headersMs),
      prefillMs: Math.round(Math.max(0, (ttftMs || totalMs) - headersMs)),
      ttft: Math.round(ttftMs || totalMs),
      frames: Number(got.frames) || 0,
      cached: Number(got.usage && got.usage.cached) || 0,
      wire: "json",
    },
    model: rt.id,
    emptyWhy: content ? "" : (typeof sse.whyEmpty === "function" ? sse.whyEmpty(got) : "模型返回了空正文"),
  };
}

export async function jsonResult(res, rt, sse, headersMs, t0, signal) {
  const txt = await readCapped(res, MAX_JSON, signal);
  if (!txt.trim()) throw fail("E_STREAM_CUT", { message: "上游回了空 JSON", stage: "读流" });
  let j;
  try { j = JSON.parse(txt); } catch (e) {
    throw fail("E_STREAM_CUT", { message: "上游回了不是合法 JSON：" + txt.replace(/\s+/g, " ").slice(0, 100), stage: "读流" });
  }
  if (j && j.error) {
    const err = readError(res.status || 200, txt, res.headers && res.headers.get ? res.headers.get("retry-after") : 0);
    throw err;
  }
  let got;
  if (typeof sse.parseCompletion === "function") got = sse.parseCompletion(j);
  else {
    const ch = (j && j.choices && j.choices[0]) || {};
    const msg = ch.message || ch.delta || (j && (j.delta || j.message)) || {};
    got = {
      content: typeof msg.content === "string" ? msg.content : "",
      reasoning: String(msg.reasoning_content || msg.reasoning || ""),
      tool_calls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
      finish: ch.finish_reason || null,
      usage: (j && j.usage) || null,
      ttft: 0,
      frames: 0,
    };
  }
  return shapeResult(got, rt, headersMs, t0, sse);
}

