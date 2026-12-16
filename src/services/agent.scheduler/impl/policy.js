// 调度策略是纯函数：不碰 timer、不碰网络，单测可以直接把时间戳和 lane 状态喂进来。
// 编排层（scheduler.js）只负责把事件接到这些判断上，避免把业务规则埋在 Promise 闭包里。
export const MAX_CANDIDATES = 4;
const MIN_STALL_MS = 800;
const MIN_FIRST_BYTE_MS = 3000;
const DEFAULT_STALL_MS = 2500;
const DEFAULT_FIRST_BYTE_MS = 10000;
// 15.0：对冲请求（hedged request）——主模型迟迟不出第一个字时，
// 在备用线上再开一条，谁先出正文谁赢，另一条立刻 abort。
// 只允许两条同时活动；4GB 机器也扛得住一份正文、一份思考、一份 SSE。
export const MAX_ACTIVE_LANES = 2;
const MIN_HEDGE_MS = 600;
const DEFAULT_HEDGE_MS = 1500;
// race 模式也要允许“先跑一条，确认主模型真的慢再开备用”。
// 上限 350ms：再慢的模型也能在 0.35s 内拿到第二路，但不会把每次请求都翻倍。
const MAX_RACE_DELAY_MS = 350;

export function refsOf(candidates, limit) {
  return Array.from(new Set((candidates || []).filter(Boolean)))
    .slice(0, Math.max(1, Math.min(MAX_CANDIDATES, Number(limit) || 1)));
}

export function stallOf(tuning) {
  const t = tuning || {};
  return {
    stallMs: Math.max(MIN_STALL_MS, Number(t.stallMs) || DEFAULT_STALL_MS),
    firstByteMs: Math.max(MIN_FIRST_BYTE_MS, Number(t.firstByteMs) || DEFAULT_FIRST_BYTE_MS),
  };
}

// 返回 "" 表示不换；"first" 表示首字超时；"quiet" 表示中途静默。
// 只有多条候选时才允许主动失败：单条线提前掐死只会得到“没字”。
export function failoverOf(lane, laneCount, at, tuning) {
  if (!lane || laneCount <= 1 || !lane.startedAt || lane.done || lane.released) return "";
  const s = stallOf(tuning);
  if (!lane.firstAt && at - lane.startedAt > s.firstByteMs) return "first";
  if (lane.lastAt && at - lane.lastAt > s.stallMs) return "quiet";
  return "";
}

export function hedgeOf(tuning) {
  const t = tuning || {};
  // race 模式：主备同时起跑是尾延迟最狠的做法，但会把上游请求数翻倍。
  // 有实测 TTFT 时延迟 1.5×p95 再开备用：正常的快线只发一条，真正排队
  // 的长尾才多一条；没有实测数据时仍按 0ms 抢首字。
  if (t.race) {
    const raw = Number(t.raceDelayMs);
    if (Number.isFinite(raw) && raw > 0) return Math.min(MAX_RACE_DELAY_MS, Math.max(0, raw));
    return 0;
  }
  const raw = Number(t.hedgeMs);
  if (Number.isFinite(raw) && raw > 0) return Math.max(MIN_HEDGE_MS, raw);
  return DEFAULT_HEDGE_MS;
}

export function ttftOf(lane, startedAt) {
  return lane && lane.firstAt ? Math.round(lane.firstAt - startedAt) : 0;
}

export function laneMeta(lanes, startedAt) {
  return Array.from(lanes.values()).map((x) => ({
    model: x.ref,
    ok: !!x.result,
    text: x.text.length,
    ttft: ttftOf(x, startedAt),
    started: !!x.started,
    first: !!x.firstAt,
    released: !!x.released, 
  }));
}
