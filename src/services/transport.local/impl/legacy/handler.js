import { fail } from "../../../../core/index.js";

// 事件流处理：只按当前 sid 过滤；text.ended / idle 才是终态，EOF 本身不算。
export function createHandler(ctx) {
  const { q, call, b, auth } = ctx;
  return (ev) => {
    const type = String(ev.type || "");
    ctx.seen[type] = (ctx.seen[type] || 0) + 1;
    const d = ev.data || ev;
    const who = String(d.sessionID || "");
    if (who && who !== ctx.sid) return;
    if (type === "session.text.delta") {
      const t = String(d.delta || "");
      if (!t) return;
      if (!ctx.ttft) ctx.ttft = Date.now() - ctx.t0;
      ctx.streamed = true;
      ctx.streamSeq += 1;
      ctx.out += t;
      if (q.onDelta) q.onDelta(t, ctx.out);
    } else if (type === "session.text.ended") {
      ctx.ended = String(d.text || "");
      // text.ended 才是正文终态；EOF 本身不是终态，不能拿半截当成功。
      ctx.terminal = true;
      // 终态帧如果带了更长的完整正文，以它为准；delta 可能只到了半截。
      if (ctx.ended && (!ctx.out || (ctx.ended.startsWith(ctx.out) && ctx.ended.length > ctx.out.length))) ctx.out = ctx.ended;
      if (ctx.out) ctx.finish();
    } else if (type === "session.reasoning.delta") {
      const t = String(d.delta || "");
      if (t) { ctx.streamed = true; ctx.think += t; if (q.onThink) q.onThink(t, ctx.think); }
    } else if (type === "session.execution.failed") {
      const er = d.error || {};
      throw fail("E_TOOL_FAIL", {
        status: Number(er.status) || 0,
        message: String(er.message || d.message || "会话里那次执行失败了").slice(0, 160),
        stage: "执行",
      });
    } else if (type === "session.execution.succeeded") {
      if (ctx.out) ctx.finish();
    } else if (type === "session.idle") {
      if (ctx.out) { ctx.terminal = true; ctx.finish(); } else ctx.idleEarly = true;
    } else if (type === "permission.asked") {
      const rid = d.requestID || d.id;
      if (rid) {
        call(b, auth, "/api/session/" + encodeURIComponent(ctx.sid) + "/permission/" + encodeURIComponent(rid) + "/reply", {
          method: "POST", body: { decision: "reject", message: "只借模型说话，不动工具" },
        }).catch(() => {});
      }
    }
  };
}
