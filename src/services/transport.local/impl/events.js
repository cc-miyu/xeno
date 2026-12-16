import { fail, nowMs as now } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { createReader } from "./reader.js";
import { parseData } from "./parser.js";

const MAX_LINE = 1024 * 1024;

// 同一 chunk 里的连续 delta 先合并，少走 async generator 和调度器；渲染仍由 40ms 合流控制。
function* drainBatch(s) {
  if (s.batchSkip) { yield { t: "skip", count: s.batchSkip }; s.batchSkip = 0; }
  if (s.batchThink) { yield { t: "think", text: s.batchThink }; s.batchThink = ""; }
  if (s.batchText) { yield { t: "delta", text: s.batchText }; s.batchText = ""; }
}

// 事件数组已经解析完，只做首字/批合并/结束标记，不再二次 JSON.parse。
function* drainEvents(s, list) {
  for (let i = 0; i < list.length; i += 1) {
    const ev = list[i];
    if (ev.t === "skip") { s.batchSkip += 1; continue; }
    // 工具调用参数也是模型真实吐出来的首字节；只回 tool_calls、没有正文的
    // 回答不能继续让 firstByte 计时器空转到超时。
    if (!s.firstFrame && (ev.t === "delta" || ev.t === "think" || ev.t === "tool")) {
      s.firstFrame = true;
      yield { t: "ttft", ms: now() - s.t0 };
    }
    if (ev.t === "delta" || ev.t === "think" || ev.t === "tool") s.saw = true;
    if (ev.t === "delta") { s.batchText += ev.text; continue; }
    if (ev.t === "think") { s.batchThink += ev.text; continue; }
    if (s.batchSkip || s.batchThink || s.batchText) yield* drainBatch(s);
    if (ev.t === "done") s.ended = true;
    yield ev;
  }
}

function* pump(s, payload) {
  parseData(payload, s.calls, s.evs);
  yield* drainEvents(s, s.evs);
}

// SSE 规范允许多行 data: 拼成同一个事件；坏行/半截 JSON 先攒到空行再拼，
// 避免把多行 data 事件误判成“坏行”而丢字。
function* flushPending(s) {
  if (!s.pendingData) return;
  const payload = s.pendingData;
  s.pendingData = "";
  yield* pump(s, payload);
}

function* feedLine(s, raw) {
  if (!raw) { yield* flushPending(s); return; }
  const payload = raw.slice(5);
  if (!payload) return;
  if (!s.pendingData) {
    if (parseData(payload, s.calls, s.evs)) yield* drainEvents(s, s.evs);
    else {
      s.pendingData = payload;
      if (s.pendingData.length > MAX_LINE) throw fail("E_STREAM_CUT", { message: "多行 SSE 事件超过 1 MB，先掐断", stage: "读流" });
    }
    return;
  }
  // 多行 data：先试“旧半截 + 这一行”拼起来；拼不成时再单独看这一行。
  // 不能先把旧半截单独 pump 掉，那会把多行 JSON 的前半段当坏行丢掉。
  const old = s.pendingData;
  const combined = old + "\n" + payload;
  s.pendingData = "";
  const tmp = [];
  if (parseData(combined, s.calls, tmp)) {
    s.evs.length = 0;
    for (const e of tmp) s.evs.push(e);
    yield* drainEvents(s, s.evs);
    return;
  }
  // 这一行自己就是完整事件：旧半截是坏行，清掉它，别拖累新事件。
  const lone = [];
  if (parseData(payload, s.calls, lone)) {
    yield* pump(s, old);
    s.evs.length = 0;
    for (const e of lone) s.evs.push(e);
    yield* drainEvents(s, s.evs);
    return;
  }
  s.pendingData = combined;
  if (s.pendingData.length > MAX_LINE) throw fail("E_STREAM_CUT", { message: "多行 SSE 事件超过 1 MB，先掐断", stage: "读流" });
}

export async function* events(body, opt) {
  const o = opt || {};
  if (!body || typeof body.getReader !== "function") {
    throw fail("E_STREAM_CUT", { message: "响应没有可读正文", stage: "读流" });
  }
  const t0 = o.t0 === undefined ? now() : o.t0;
  const readerImpl = createReader(body, o);
  const dec = new TextDecoder("utf-8");
  const s = {
    calls: [], evs: [], pendingData: "", firstFrame: false, saw: false,
    ended: false, batchText: "", batchThink: "", batchSkip: 0, t0,
  };
  let buf = "";
  let pos = 0;
  try {
    while (!s.ended) {
      const chunk = await readerImpl.readNext();
      if (chunk.err) {
        if (o.signal && o.signal.aborted) throw fail("E_CANCEL", { message: "这一轮已经停下" });
        if (readerImpl.isStopped()) { s.ended = true; break; }
        throw chunk.err;
      }
      if (o.signal && o.signal.aborted) throw fail("E_CANCEL", { message: "这一轮已经停下" });
      if (chunk.done) {
        buf += dec.decode();
        if (buf.length > MAX_LINE) throw fail("E_STREAM_CUT", { message: "上游单行超过 1 MB，缓冲区要失控，先掐断", stage: "读流" });
        break;
      }
      buf += dec.decode(chunk.value, { stream: true });
      // 每一行都从当前 pos 重新找换行；continue 回到这里，不会重复扫已处理的前缀。
      for (;;) {
        if (s.ended) break;
        const cut = buf.indexOf("\n", pos);
        if (cut < 0) break;
        if (cut - pos > MAX_LINE) throw fail("E_STREAM_CUT", { message: "上游单行超过 1 MB，缓冲区要失控，先掐断", stage: "读流" });
        let raw = buf.slice(pos, cut);
        pos = cut + 1;
        if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
        // 正文行占绝大多数，直接认首字符，不再为整行 JSON 复制一份 trim。
        if (raw.charCodeAt(0) !== 100 || !raw.startsWith("data:")) {
          if (!raw.trim()) yield* flushPending(s);
          continue;
        }
        yield* feedLine(s, raw);
      }
      if (pos) {
        // chunk 正常以换行结尾时 pos 正好等于长度；直接清空，别切出一个空串。
        buf = pos >= buf.length ? "" : buf.slice(pos);
        pos = 0;
      }
      if (buf.length > MAX_LINE) throw fail("E_STREAM_CUT", { message: "上游一直没有换行，缓冲超过 1 MB，先掐断", stage: "读流" });
      // 一个网络 chunk 内的完整行已经解析完，必须现在交付。少这一句时，
      // 全是 delta、没有 finish/usage 的流会把整段正文攒到 EOF 才吐。
      if (s.batchSkip || s.batchThink || s.batchText) yield* drainBatch(s);
      if (s.saw) readerImpl.armIdle(s.saw, s.ended);
    }
    // EOF 可能停在一个没有换行的 data: 行上；先冲掉多行事件，再解析残余。
    if (s.pendingData) yield* flushPending(s);
    if (!s.ended && buf.trim()) {
      let raw = buf;
      if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1);
      if (raw.startsWith("data:")) {
        const payload = raw.slice(5);
        if (payload) yield* pump(s, payload);
      }
    }
    yield* drainBatch(s);
  } catch (e) {
    // 读流中断时，当前 chunk 里已经解析出的正文还在 batchText / pendingData 里；
    // 不先冲掉会只剩一个 error，用户看到的半截正文就丢了。
    if (s.pendingData) yield* flushPending(s);
    yield* drainBatch(s);
    const err = coerce(e, "E_STREAM_CUT");
    err.partial = true;
    yield { t: "error", err };
    return;
  } finally {
    readerImpl.cleanup();
  }
}
