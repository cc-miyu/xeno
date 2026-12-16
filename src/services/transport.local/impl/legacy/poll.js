// 消息表兜底：SSE 吐字时完全不轮询；安静了才查一次，避免把流切成一块一块。
//
// 轮询本身是"尽力而为"，单次失败不该打断流。但"尽力"不等于"无声"：
// 原来一次失败就是 catch(()=>"")，连续失败几十次的表现和"服务还没写完"完全一样，
// 用户只会看到一直转圈。现在连续失败到阈值就把错误交给 finalize 统一抛。
const POLL_FAIL_MAX = 8;

export async function pollText(ctx, call) {
  let full;
  try {
    full = await ctx.assistantText(ctx.b, ctx.auth, ctx.sid, ctx.signal);
    ctx.pollFails = 0;
    ctx.lastPollErr = null;
  } catch (e) {
    ctx.pollFails = (ctx.pollFails || 0) + 1;
    ctx.lastPollErr = e;
    if (ctx.pollFails >= POLL_FAIL_MAX) {
      // 连续失败到阈值：这不是"再等等就好"，是链路断了。交回 finalize 抛明确的断流错误。
      ctx.streamErr = ctx.streamErr || e;
      ctx.done = true;
    }
    return ctx.out;
  }
  if (!full || ctx.done || full.length <= ctx.out.length) return ctx.out;
  if (!ctx.ttft) ctx.ttft = Date.now() - ctx.t0;
  if (full.startsWith(ctx.out)) {
    const add = full.slice(ctx.out.length);
    ctx.out = full;
    ctx.lastStreamAt = Date.now();
    if (ctx.q.touch) ctx.q.touch();
    if (ctx.q.onDelta) ctx.q.onDelta(add, ctx.out);
  } else if (!ctx.streamed) {
    ctx.out = full;
    ctx.lastStreamAt = Date.now();
    if (ctx.q.touch) ctx.q.touch();
    if (ctx.q.onDelta) ctx.q.onDelta(full, ctx.out);
  }
  return ctx.out;
}

function stampStream(ctx) {
  if (ctx.streamSeq !== ctx.stampedSeq) {
    ctx.stampedSeq = ctx.streamSeq;
    ctx.lastStreamAt = Date.now();
  }
}

export async function startPoll(ctx, call, wait) {
  while (!ctx.done) {
    stampStream(ctx);
    if (ctx.streamed && Date.now() - ctx.lastStreamAt < 1200) {
      await ctx.sleep(200);
      continue;
    }
    await pollText(ctx, call);
    // 流已经开过口，但久到 silentMs 没有新 chunk：SSE 可能被中间层掐了，按完成收尾。
    if (ctx.streamed && ctx.out && Date.now() - ctx.lastStreamAt > ctx.silentMs) { ctx.finish(); return; }
    // 每一轮都必须有真正的间隔。wait 不可用时 race 里只剩 sleep，
    // 结构上就不存在“两个 Promise 同时立刻 settle”的忙循环。
    const tick = ctx.sleep(ctx.out ? ctx.pollMs : ctx.slowMs).then(() => "tick");
    const r = ctx.waitGone ? await tick : await Promise.race([tick, wait()]);
    if (ctx.done) return;
    if (r === "gone") ctx.waitGone = true;
    if (r === "ready") {
      for (let i = 0; i < 2 && !ctx.out; i += 1) { await ctx.sleep(150); await pollText(ctx, call); }
      ctx.finish();
      return;
    }
    if (Date.now() - ctx.t0 > ctx.hardMs) { ctx.finish(); return; }
  }
}
