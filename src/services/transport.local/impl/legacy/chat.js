import { fail, cancelReader, createClock, later, cancelLater } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";
import { authOf, trim, TIMING } from "../protocol.js";
import { finalizeLegacy } from "./finalize.js";
import { createHandler } from "./handler.js";
import { openSession } from "./session.js";
import { startPoll } from "./poll.js";
import { readStream } from "./stream.js";

// 老路只负责编排：建会话、事件处理、读流、轮询、收口各自独立。
export async function legacyChat(deps, assistantText, pullText, base, key, req, opt2) {
  const { fetchImpl, call, locate } = deps;
  const q = opt2 || {};
  const b = trim(base);
  const auth = authOf(key);
  const signal = q.signal;
  if (signal && signal.aborted) throw fail("E_CANCEL", { message: "已停下" });
  const t0 = Date.now();
  const ctx = {
    fetchImpl, call, locate, b, auth, req, q, signal, t0,
    silentMs: Number(q.silentMs) > 0 ? Number(q.silentMs) : TIMING.silentMs,
    probeMs: Number(q.probeMs) > 0 ? Number(q.probeMs) : TIMING.probeMs,
    pollMs: Number(q.pollMs) > 0 ? Number(q.pollMs) : TIMING.pollMs,
    slowMs: Number(q.slowMs) > 0 ? Number(q.slowMs) : TIMING.slowMs,
    hardMs: Number(q.hardMs) > 0 ? Number(q.hardMs) : 120000,
    sid: "", reader: null, seen: Object.create(null), dir: "",
    dec: new TextDecoder(), buf: "", out: "", think: "", ttft: 0,
    ended: "", terminal: false, idleEarly: false, done: false, streamed: false,
    lastStreamAt: t0, streamSeq: 0, stampedSeq: 0, streamErr: null,
    assistantText, pullText,
  };
  const dflt = createClock();
  ctx.sleep = q.sleep || ((ms) => dflt.sleep(ms));
  ctx.nap = (ms, fn) => {
    const t = later(ms, fn);
    return () => cancelLater(t);
  };
  let finish = () => {};
  ctx.finished = new Promise((r) => {
    finish = () => { if (ctx.done) return; ctx.done = true; r(); };
  });
  ctx.finish = finish;

  try {
    await openSession(ctx);
    const handle = createHandler(ctx);
    // wait 是实验性接口，只认一次：失败不是“还没好”，是“这个版本没有它”。
    // 把错误吞成 false 会污染 race 的每一轮判断，所以这里显式返回 ready / gone。
    let waitTaken = false;
    ctx.waitGone = false;
    const waitOnce = () => {
      if (waitTaken) return Promise.resolve("gone");
      waitTaken = true;
      return call(b, auth, "/api/experimental/session/" + encodeURIComponent(ctx.sid) + "/wait", {
        method: "POST", signal, stage: "等完成",
      }).then(() => "ready", () => "gone");
    };

    startPoll(ctx, call, waitOnce).catch(() => { /* best-effort：轮询失败不盖掉已经上屏的字 */ });
    if (ctx.reader) readStream(ctx, handle).catch((e) => { ctx.streamErr = e; ctx.finish(); });

    await ctx.finished;
    return await finalizeLegacy(ctx, pullText);
  } catch (e) {
    throw coerce(e, "E_NET");
  } finally {
    cancelReader(ctx.reader);
    if (ctx.sid) {
      const guard = (typeof AbortSignal !== "undefined" && AbortSignal.timeout) ? AbortSignal.timeout(1500) : signal;
      try {
        await fetchImpl(b + "/api/session/" + encodeURIComponent(ctx.sid) + "/interrupt", {
          method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: "{}",
          signal: guard,
        });
      } catch (e) { /* best-effort：中断失败不该盖掉正文 */ }
      try {
        await fetchImpl(b + "/api/session/" + encodeURIComponent(ctx.sid), { method: "DELETE", headers: { Authorization: auth }, signal: guard });
      } catch (e) { /* best-effort：同上 */ }
    }
  }
}
