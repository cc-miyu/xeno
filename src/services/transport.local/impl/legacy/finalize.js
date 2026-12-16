import { fail, cancelReader } from "../../../../core/index.js";

// 收口只认终态：EOF but no terminal 先拉消息表；拉不到更长全文就明确报断流。
export async function finalizeLegacy(ctx, pullText) {
  if (ctx.streamErr) throw ctx.streamErr;
  cancelReader(ctx.reader);
  ctx.reader = null;

  if (!ctx.out.trim() && ctx.ended.trim()) {
    ctx.out = ctx.ended.trim();
    ctx.terminal = true;
  }
  let recovered = false;
  if (ctx.out.trim() && !ctx.terminal) {
    // 拉不到全文和"拉到但没变长"是两种断流。原来都压成 ""，报错文案只能写半截
    // 长度，看不出是网络失败还是服务真的没写完。这里把拉取失败原样带到文案里。
    const pull = await pullText(ctx.b, ctx.auth, ctx.sid, ctx.signal).then((t) => ({ t }), (e) => ({ t: "", e }));
    const fullText = String(pull.t || "").trim();
    if (fullText && fullText.length > ctx.out.trim().length && fullText.startsWith(ctx.out.trim())) {
      ctx.out = fullText;
      recovered = true;
    } else {
      throw fail("E_STREAM_CUT", {
        message: "本机服务在正文终态前断了（会话 " + ctx.sid + "）"
          + (pull.e ? "；拉全文也失败：" + ((pull.e && pull.e.code) || "") + " " + ((pull.e && pull.e.message) || pull.e) : "；拉到全文但没比已收到的更长")
          + "；只拿到半截：" + ctx.out.trim().slice(0, 80),
        partial: ctx.out,
        stage: "读流",
      });
    }
  }

  if (!ctx.out.trim()) {
    const pull = await pullText(ctx.b, ctx.auth, ctx.sid, ctx.signal).then((t) => ({ t }), (e) => ({ t: "", e }));
    const got = String(pull.t || "").trim() || ctx.ended.trim();
    if (got) {
      if (ctx.q.onDelta) ctx.q.onDelta(got);
      return {
        content: got, reasoning: ctx.think, tool_calls: [],
        ttft: ctx.ttft || Date.now() - ctx.t0, ms: Date.now() - ctx.t0, model: ctx.req.modelId, via: "legacy+msg",
      };
    }
    const types = Object.keys(ctx.seen).map((k) => k + "×" + ctx.seen[k]).join("、") || "一帧都没收到";
    const subOnly = Object.keys(ctx.seen).length <= 1 && ctx.seen["server.connected"];
    throw fail("E_STREAM_CUT", {
      message: "本机服务没推正文（会话 " + ctx.sid + "）。收到的事件：" + types
        + "；首字：" + (ctx.ttft ? ctx.ttft + "ms" : "没等到")
        + (ctx.idleEarly ? "（idle 先到，已忽略）" : "")
        + (pull.e ? "；拉消息表失败：" + ((pull.e && pull.e.code) || "") + " " + ((pull.e && pull.e.message) || pull.e) : "；消息表里也没有正文")
        + (subOnly ? "；订阅只回了 server.connected，说明事件没广播到这个目录（" + ctx.dir + "）" : ""),
      stage: "读流",
    });
  }
  return {
    content: ctx.out.trim(), reasoning: ctx.think, tool_calls: [],
    ttft: ctx.ttft || Date.now() - ctx.t0, ms: Date.now() - ctx.t0, model: ctx.req.modelId,
    via: recovered ? "legacy+msg" : (ctx.streamed ? "legacy" : "legacy+msg"),
  };
}
