import { fail, later, cancelLater, cancelReader } from "../../../core/index.js";
import { truncate } from "../../../lib/index.js";
import { isPrivateHost } from "../../../lib/net.js";
import { linksFromHtml, rssLinks, textFromHtml } from "./html.js";
export { textFromHtml } from "./html.js";

const LIMIT = 8 * 1024 * 1024;

async function dropBody(res) {
  try {
    if (res && res.body && typeof res.body.cancel === "function") await res.body.cancel();
  } catch (e) { /* best-effort：已经在拦截路径上，取消失败也不能把正文交出去 */ }
}

// 所有响应都必须有硬上限。旧 search 直接 res.text()，一个大页面能把
// 4GB 机器的扩展进程直接顶爆；这里统一成流式计数，超了立刻掐。
async function readLimited(res, limit, what) {
  if (!res || !res.body || typeof res.body.getReader !== "function") return "";
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw fail("E_NET", { message: (what || "响应") + "超过 " + Math.round(limit / 1024) + "KB，已经掐断" });
      text += dec.decode(value, { stream: true });
    }
    text += dec.decode();
  } finally {
    cancelReader(reader);
  }
  return text;
}

function searchSignal(parent, ms, outer) {
  const ctl = new AbortController();
  const timer = later(ms, () => ctl.abort());
  const relay = () => ctl.abort();
  if (parent) {
    if (parent.aborted) relay();
    else parent.addEventListener("abort", relay, { once: true });
  }
  if (outer) {
    if (outer.signal.aborted) relay();
    else outer.signal.addEventListener("abort", relay, { once: true });
  }
  return {
    signal: ctl.signal,
    close() {
      cancelLater(timer);
      if (parent) {
        parent.removeEventListener("abort", relay);
      }
      if (outer) {
        outer.signal.removeEventListener("abort", relay);
      }
    },
  };
}

async function engineRows(f, url, parent, parse, outer) {
  const ctl = searchSignal(parent, 8000, outer);
  try {
    const res = await f(url, {
      signal: ctl.signal,
      redirect: "follow",
      headers: {
        Accept: "text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8",
        "User-Agent": "Mozilla/5.0 Xeno",
      },
    });
    if (isPrivateHost(res.url || "")) {
      await dropBody(res);
      throw fail("E_TOOL_BLOCKED", { message: "搜索页重定向到了本机/内网/元数据地址，已拦截" });
    }
    if (!res.ok) throw fail("E_NET", { status: res.status, message: "搜索回了 " + res.status });
    const rows = parse(await readLimited(res, 2 * 1024 * 1024, "搜索页"));
    if (!rows.length) throw fail("E_NET", { message: "搜索页没有结果" });
    return rows;
  } finally {
    ctl.close();
  }
}

function inputOf(args, op) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    throw fail("E_TOOL_ARGS", { message: op + " 需要参数对象" });
  }
  return args;
}

function requiredText(args, key, op) {
  const v = args[key];
  if (typeof v !== "string" || !v.trim()) {
    throw fail("E_TOOL_ARGS", { message: op + " 缺 " + key });
  }
  return v;
}

// fetchText 自己挂硬超时：只靠外层 turn 兜底，tarpit 服务器会白等到 250 秒。
function withTimeout(signal, ms) {
  const t = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(ms) : null;
  if (!t || !signal) return signal || t;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([signal, t]);
  const ctl = new AbortController();
  const hit = () => { if (!ctl.signal.aborted) ctl.abort(); };
  signal.addEventListener("abort", hit, { once: true });
  t.addEventListener("abort", hit, { once: true });
  return ctl.signal;
}

// definitions.js 的 risk 只校验初始 URL；浏览器 fetch 会自动跟随 302，
// 所以实际发请求的网络层必须再查入口与最终地址。浏览器侧还有
// background/redirect-guard.js 的 webRequest 拦截，在重定向请求发出前取消。
async function fetchTextWith(f, args, ctx) {
  const a = inputOf(args, "fetchText");
  const url = requiredText(a, "url", "fetchText");
  if (isPrivateHost(url)) {
    throw fail("E_TOOL_BLOCKED", { message: "fetch 只取公网地址；本机/内网/元数据地址一律不走" });
  }
  let res;
  try {
    res = await f(url, {
      signal: withTimeout(ctx && ctx.signal, 20000),
      redirect: "follow",
      headers: { Accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
    });
  } catch (e) {
    if (e && (e.name === "AbortError" || e.name === "TimeoutError")) throw e;
    throw fail("E_NET", {
      message: "取 " + url + " 没成功：" + String((e && e.message) || e) + "（如果地址重定向到本机/内网，安全策略会直接掐断）",
      retryable: true,
    }, e);
  }
  // 拿不到最终 URL 也按不可信处理：宁可拒绝，不赌它没有发生重定向。
  const finalUrl = String(res.url || "");
  if (isPrivateHost(finalUrl)) {
    await dropBody(res);
    throw fail("E_TOOL_BLOCKED", { message: "fetch 只取公网地址；重定向后的地址属于本机/内网/元数据，已拦截" });
  }
  if (!res.ok) {
    const extra = { status: res.status, message: "取 " + url + " 回了 " + res.status };
    if (res.status < 500) extra.retryable = false;
    throw fail("E_NET", extra);
  }
  const ct = String((res.headers && res.headers.get("content-type")) || "");
  if (!res.body || typeof res.body.getReader !== "function") {
    throw fail("E_NET", { status: res.status, message: "响应没有可读正文，可能是 204/HEAD 或网关把 body 丢了" });
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let size = 0;
  let text = "";
  const cap = Number(a.max_chars) > 0 ? Number(a.max_chars) : 2000;
  const from = Number(a.cursor) > 0 ? Number(a.cursor) : 0;
  const limit = Number(a.max_bytes) > 0 ? Math.min(LIMIT, Number(a.max_bytes)) : LIMIT;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        throw fail("E_NET", { message: "这个响应超过 " + Math.round(limit / 1024) + "KB，不整段拉。要哪一块给个 cursor，或者直接给接口地址" });
      }
      text += dec.decode(value, { stream: true });
      if (text.length > from + cap + 4096) break;
    }
    text += dec.decode();
  } catch (e) {
    cancelReader(reader);
    throw e;
  }
  cancelReader(reader);
  if (/json/i.test(ct)) {
    try { text = JSON.stringify(JSON.parse(text), null, 1); } catch (e) { /* best-effort：声明 JSON 但正文不合法，按原文返回 */ }
  } else if (/html/i.test(ct)) {
    text = textFromHtml(text);
  }
  const got = truncate(text, cap, from);
  return {
    text: got.text || "（这个地址没有正文）",
    hasMore: got.hasMore,
    cursor: got.hasMore ? got.cursor : from + (got.text || "").length,
    meta: { url, bytes: size, ct, total: got.total },
  };
}

export function createNet(fetchImpl) {
  const f = fetchImpl || ((...a) => fetch(...a));
  async function fetchText(args, ctx) { return fetchTextWith(f, args, ctx); }

  async function search(args, ctx) {
    const a = inputOf(args, "search");
    const q = requiredText(a, "query", "search");
    const enc = encodeURIComponent(q);
    // 两家同时发，谁先给出非空结果谁赢；另一边在首轮结果到手后立刻掐掉。
    // 只影响“搜线索”的失败等待，不绕过任何鉴权/地区限制。
    const engines = [
      { name: "ddg", url: "https://duckduckgo.com/html/?q=" + enc, parse: linksFromHtml },
      { name: "bing", url: "https://www.bing.com/search?format=rss&count=8&mkt=zh-CN&q=" + enc, parse: rssLinks },
    ];
    const stops = engines.map(() => new AbortController());
    const jobs = engines.map((e, i) => engineRows(f, e.url, ctx && ctx.signal, e.parse, stops[i])
      .then((rows) => ({ name: e.name, rows })));
    try {
      const first = await Promise.any(jobs);
      const cap = Number(a.max_chars) > 0 ? Number(a.max_chars) : 1500;
      const text = first.rows.join("\n");
      // 回执里给了 cursor 就得真的认它，否则模型照着传会被 schema 丢掉、下一步搜同一页。
      const from = Math.max(0, Number(a.cursor) || 0);
      return { text: text.slice(from, from + cap), hasMore: from + cap < text.length, cursor: from + cap };
    } catch (e) {
      const attempts = engines.map((engine, i) => ({
        engine: engine.name,
        message: String((e && e.errors && e.errors[i] && e.errors[i].message) || (e && e.message) || "没有返回"),
      }));
      throw fail("E_NET", {
        message: "两家搜索都没接上：" + attempts.map((x) => x.engine + " " + x.message).join("；"),
        attempts,
        retryable: true,
      }, e);
    } finally {
      for (const s of stops) s.abort();
    }
  }

  // 只给本机中转用：返回原始 JSON 和状态，不让调用方自己碰 fetch。
  async function postJSON(args, ctx) {
    const a = inputOf(args, "postJSON");
    const url = requiredText(a, "url", "postJSON");
    const body = String(a.body || "");
    const res = await f(url, {
      method: "POST",
      signal: withTimeout(ctx && ctx.signal, 20000),
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      body,
    });
    const txt = await readLimited(res, LIMIT, "本机中转响应");
    let json = null;
    if (txt) {
      try { json = JSON.parse(txt); }
      catch (e) {
        // 静默吞成 null，调用方分不清“服务返回空”和“返回了非法 JSON”。
        throw fail("E_NET", { status: res.status, message: "本机中转回了非法 JSON：" + String(txt).slice(0, 80), retryable: false }, e);
      }
    }
    return { ok: res.ok, status: res.status, json };
  }

  return { fetchText, search, postJSON };
}
