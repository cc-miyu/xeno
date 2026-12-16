import * as control from "../control.js";

// 一次模型流：只负责把调度器事件翻译成本轮的 delta/思考/切换。
export function createStreamer({ scheduler, catalog, cfg, o, funnel }) {
  const { f, at } = funnel;

  return async function streamStep({ msgs, tools, turn, candidates, lanes, modelId, modeHint, task, withTools, firstByteMs, cacheKey }) {
    let lastText = "";
    let lastThink = "";
    const p0 = lanes > 1 ? catalog.perfOf(candidates[0], cfg) : null;
    const head = p0 && p0.n >= 3 && p0.p95 ? p0.p95 : (p0 ? p0.ttft : 0);
    // 跨供应商 0ms 抢尾延迟；同一供应商共用队列，按 1.5×p95 再开备用。
    const raceDelayMs = lanes > 1 ? control.raceDelayOf(head, candidates[0], candidates[1]) : 0;
    const forceNow = withTools && modeHint === "act" && !task.okCalls;
    const r = await scheduler.call(candidates, {
      messages: msgs, tools, turn,
      requestMs: cfg.requestMs, think: cfg.think,
      retries: Math.max(0, Math.min(3, Number(cfg.retries) || 0)), firstByteMs,
      maxTokens: cfg.maxTokens,
      cacheKey,
      force: forceNow,
    }, {
      onDelta: (t, all) => {
        if (!f.firstDeltaMs) f.firstDeltaMs = at();
        lastText = all;
        if (o.onDelta) o.onDelta(t, all);
      },
      onThink: (t, all) => { lastThink = all; if (o.onThink) o.onThink(t, all); },
      onReset: (text, all, meta) => {
        lastText = all;
        if (o.onReset) o.onReset(text, all, meta);
        else if (o.onDelta) o.onDelta(text, all);
      },
      onSwitch: (meta) => { if (o.onSwitch) o.onSwitch(meta); },
    }, {
      lanes,
      // 跨供应商 0ms 并排抢首字；同一供应商按实测 p95 延迟开备用。
      race: lanes > 1,
      raceDelayMs,
      hedgeMs: Number(cfg.hedgeMs) || 1500,
      stallMs: Number(cfg.stallMs) || 2500,
      firstByteMs,
      turnMs: cfg.turnMs === 0 ? 0 : (Number(cfg.turnMs) || 250000),
      record: (ref, laneTtft, ms, chars) => catalog.markLatency(ref, laneTtft, ms, chars, cfg),
    });
    return { r, lastText, lastThink };
  };
}
