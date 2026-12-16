import { fail, later, cancelLater, nowMs as now, safeCall } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { MAX_ERR, bodyTextOf, jsonResult, layerFromError, looksLikeSse, readCapped, readError, retryAfterMs } from "./wire.js";

function linkedSignal(a, b) {
  if (!a) return { signal: b, close: () => {} };
  if (!b) return { signal: a, close: () => {} };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any([a, b]), close: () => {} };
  }
  const ctl = new AbortController();
  const abort = () => { if (!ctl.signal.aborted) ctl.abort(); };
  a.addEventListener("abort", abort, { once: true });
  b.addEventListener("abort", abort, { once: true });
  return {
    signal: ctl.signal,
    close: () => {
      a.removeEventListener("abort", abort);
      b.removeEventListener("abort", abort);
    },
  };
}

// 发请求只等响应头；正文由 once 的 bodyLimit 和 SSE 首字计时看住。
async function openLine(env, rt, req, layers, turn) {
  const cfg = env.getCfg();
  const url = String(rt.base || "").replace(/\/+$/, "") + "/chat/completions";
  const t0 = now();
  const requestMs = Number(req.requestMs) > 0 ? Number(req.requestMs) : (Number(cfg.requestMs) > 0 ? Number(cfg.requestMs) : 0);
  const hardMs = requestMs || 300000;
  const bodyMs = requestMs || 20000;
  const firstByteMs = Number(req.firstByteMs) > 0 ? Number(req.firstByteMs) : (Number(cfg.firstByteMs) || 10000);
  const body = bodyTextOf(rt, req, layers, cfg);
  // 请求级控制器在发请求前就建好：首字超时不仅 cancel body，也能真正
  // abort 底层 fetch，避免连接在后台继续占着 socket。
  const lineCtl = new AbortController();
  const state = { why: "" };
  const relay = () => {
    if (!state.why) state.why = "turn";
    lineCtl.abort();
  };
  if (turn.signal && turn.signal.aborted) relay();
  else if (turn.signal) turn.signal.addEventListener("abort", relay, { once: true });
  const unlink = () => {
    if (turn.signal) turn.signal.removeEventListener("abort", relay);
  };
  let fetchMix = null;
  const close = () => {
    if (fetchMix) { fetchMix.close(); fetchMix = null; }
    unlink();
  };
  let res;
  try {
    res = await turn.run((signal) => {
      fetchMix = linkedSignal(signal, lineCtl.signal);
      return env.fetchImpl(url, {
        method: "POST",
        headers: Object.assign({
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          "Cache-Control": "no-cache",
          "X-Accel-Buffering": "no",
          Authorization: rt.kind === "oc" ? env.local.authOf(rt.key) : "Bearer " + (rt.key || ""),
        }, req.headers || {}),
        body,
        signal: fetchMix.signal,
      });
    }, { hardMs, what: "模型回话", stage: "请求" });
  } catch (e) {
    close();
    throw e;
  }
  return { res, close, state, lineCtl, url, body, t0, cfg, bodyMs, firstByteMs, headersMs: now() - t0, requestMs };
}

// 首字超时只掐这一条请求，不 abort 调用方的 turn；同一 turn 还要试下一条候选。
async function readSse(env, rt, res, line, hooks, turn) {
  const { state, lineCtl, t0 } = line;
  const firstByteTimeout = () => fail("E_TIMEOUT", {
    message: "已经 " + Math.round(line.firstByteMs / 1000) + " 秒没有一个字回来，掐了",
    stage: "首字",
  });
  const fb = turn.firstByte(line.firstByteMs, () => {
    state.why = "firstByte";
    // cancel 失败也必须继续 abort 底层请求；body.cancel() 可能返回 undefined。
    safeCall(() => {
      const p = res.body.cancel();
      if (p && typeof p.catch === "function") p.catch(() => {});
    });
    lineCtl.abort();
  });
  try {
    const got = await env.sse.consume(env.sse.events(res.body, { t0, touch: () => turn.touch(), signal: lineCtl.signal }), {
      onDelta: hooks.onDelta,
      onThink: hooks.onThink,
      onTool: hooks.onTool,
      onFirst: () => fb.hit(),
    });
    if (state.why === "firstByte" && !got.ttft) throw firstByteTimeout();
    // 任何上游都可能在 finish/DONE 前干净地关流：要么 reader 拿到 EOF，要么空闲计时收尾，
    // 两条路都不报错。没结束帧的半截不能当完整回答——不分 provider 一律按断流处理，
    // 不再用 per-provider 开关决定谁才配被检查。
    if (!got.finish && (got.content || got.tool_calls.length)) {
      throw fail("E_STREAM_CUT", {
        message: "上游在结束帧前关闭了连接",
        partial: got.content || "",
        stage: "读流",
      });
    }
    return got;
  } catch (e) {
    fb.close();
    const err = coerce(e, "E_STREAM_CUT");
    if (state.why === "firstByte") throw firstByteTimeout();
    if (err.partial === undefined) err.partial = "";
    err.ttft = Number(err.ttft) || 0;
    env.hit(rt, 0, now() - t0, String((e && e.message) || ""), { failed: true });
    throw err;
  } finally {
    fb.close();
  }
}

function resultOf(env, rt, req, got, line) {
  const totalMs = now() - line.t0;
  const cacheNote = req && req.__warm ? null : env.CACHE.note(String(rt.id || "") + "|" + String((req && req.cacheKey) || ""), got.usage);
  const ttftMs = Number(got.ttft) || totalMs;
  const prefillMs = Math.max(0, ttftMs - line.headersMs);
  env.hit(rt, line.res.status, totalMs, "", {
    headersMs: Math.round(line.headersMs), prefillMs: Math.round(prefillMs),
    cached: cacheNote ? cacheNote.cached : 0, input: cacheNote ? cacheNote.input : 0,
  });
  return {
    content: got.content,
    reasoning: got.reasoning,
    tool_calls: got.tool_calls,
    finish: got.finish,
    usage: got.usage,
    cached: Number(got.usage && got.usage.cached) || 0,
    ttft: got.ttft || (now() - line.t0),
    frames: Number(got.frames) || 0,
    headersMs: Math.round(line.headersMs),
    prefillMs: Math.round(prefillMs),
    ms: totalMs,
    meta: {
      headersMs: Math.round(line.headersMs),
      prefillMs: Math.round(prefillMs),
      ttft: Math.round(ttftMs),
      frames: Number(got.frames) || 0,
      cached: Number(got.usage && got.usage.cached) || 0,
      input: cacheNote ? cacheNote.input : 0,
      cacheHit: !!(cacheNote && cacheNote.hit),
      cacheRate: cacheNote ? cacheNote.rate : 0,
    },
    model: rt.id,
    emptyWhy: got.content ? "" : env.sse.whyEmpty(got),
  };
}

export async function once(env, rt, req, layers, hooks, turn, retryAfterHint) {
  const line = await openLine(env, rt, req, layers, turn);
  const { res, lineCtl, state, t0, bodyMs } = line;
  const bodyLimit = (what, fn) => {
    const timer = later(bodyMs, () => { state.why = "body"; lineCtl.abort(); });
    return Promise.resolve().then(fn).then((got) => {
      if (state.why === "body") throw fail("E_TIMEOUT", { message: "上游 " + what + " 正文 " + Math.round(bodyMs / 1000) + " 秒没吐完，掐了", stage: "读流" });
      return got;
    }).finally(() => cancelLater(timer));
  };
  if (!res.ok) {
    const txt = await bodyLimit("错误", () => readCapped(res, MAX_ERR, lineCtl.signal));
    env.hit(rt, res.status, line.headersMs, txt);
    const err = readError(res.status, txt, retryAfterMs(res.headers.get("retry-after")) || retryAfterHint);
    err.layer = layerFromError(txt);
    line.close();
    throw err;
  }
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  // 少数兼容层忽略 stream:true，直接回 application/json；旧实现会把它当空
  // SSE 收尾，用户只看到“空正文”。这里先把非流 JSON 接住。
  const jsonCt = /application\/(?:[^;]*\+)?json/i.test(ct);
  const plainCt = /text\/plain/i.test(ct);
  if (jsonCt || (plainCt && !(await looksLikeSse(res)))) {
    // 非流式 JSON 也要有身体读取上限；响应头到了但 body 一直不吐，
    // 不能把扩展进程吊死在一个 reader.read() 上。
    try {
      const got = await bodyLimit("JSON", () => jsonResult(res, rt, env.sse, line.headersMs, t0, lineCtl.signal));
      safeCall(hooks.onFirst, 0);
      if (got.reasoning) safeCall(hooks.onThink, got.reasoning, got.reasoning);
      if (got.content) safeCall(hooks.onDelta, got.content, got.content);
      for (const tc of got.tool_calls || []) safeCall(hooks.onTool, tc.index, tc);
      env.hit(rt, res.status, got.ms, "", { wire: "json", headersMs: Math.round(line.headersMs) });
      return got;
    } finally {
      line.close();
    }
  }
  if (/text\/html|application\/xhtml/i.test(ct)) {
    const txt = await bodyLimit("错误", () => readCapped(res, MAX_ERR, lineCtl.signal));
    env.hit(rt, res.status, line.headersMs, txt);
    line.close();
    throw fail("E_NET", { status: res.status, message: "上游回了 HTML 而不是事件流：" + txt.replace(/\s+/g, " ").slice(0, 100) });
  }
  if (!res.body) {
    line.close();
    throw fail("E_STREAM_CUT", { message: "响应没有正文流", stage: "读流" });
  }
  try {
    const got = await readSse(env, rt, res, line, hooks, turn);
    return resultOf(env, rt, req, got, line);
  } finally {
    line.close();
  }
}
