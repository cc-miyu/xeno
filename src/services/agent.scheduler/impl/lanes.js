import { cancelLater, fail, nowMs as now } from "../../../core/index.js";
import { MAX_ACTIVE_LANES, hedgeOf } from "./policy.js";

const HEDGE_SLACK_MS = 5;

// lane 生命周期：创建后只允许 started → done/released 两条终态。
// 网络回调、看门狗和最终收口都从这里改状态，避免各自直接动 st.active。
export function createLaneOps(run) {
  const { st, gateway, clock, req, h, t } = run;

  const retire = (lane) => {
    if (!lane || lane.retired) return;
    lane.retired = true;
    st.active = Math.max(0, st.active - 1);
  };

  const closeLane = (lane) => { if (lane && lane.turn) lane.turn.close(); };

  const clean = () => {
    if (st.watch) { cancelLater(st.watch); st.watch = null; }
    if (st.hedgeTimer) { cancelLater(st.hedgeTimer); st.hedgeTimer = null; }
    if (st.hedgeFallback) { cancelLater(st.hedgeFallback); st.hedgeFallback = null; }
    for (const lane of st.lanes.values()) { retire(lane); closeLane(lane); }
  };

  const releaseLane = (lane, why) => {
    if (!lane || lane.released) return;
    lane.released = true;
    lane.done = true;
    st.released += 1;
    retire(lane);
    lane.error = lane.error || fail("E_CANCEL", { message: why || "备用接管前掐掉" });
    closeLane(lane);
  };

  const releaseOthers = (keep, why) => {
    // 主模型第一个正文 delta 到达时已经清掉了所有对冲线；后面每个 delta
    // 不必再把 lanes 走一遍。切换主模型时 become 会单独 release 旧线。
    if (st.othersReleased) return;
    st.othersReleased = true;
    for (const lane of st.lanes.values()) {
      if (lane !== keep && lane.started && !lane.released && !lane.done) releaseLane(lane, why || "另一条线已经先出字");
    }
  };

  const become = (lane, reason) => {
    if (!lane || st.finished || lane.released) return;
    const from = st.primary && st.primary !== lane ? st.primary : null;
    if (from) releaseLane(from, "备用接管");
    st.primary = lane;
    lane.aligned = false;
    if (!st.emitted && lane.text) {
      st.emitted = lane.text;
      lane.aligned = true;
      if (h.onDelta) h.onDelta(lane.text, st.emitted);
    } else if (lane.text) {
      run.align(lane, reason);
    }
    if (h.onSwitch) {
      h.onSwitch({ from: from ? from.ref : "", to: lane.ref, reason: reason || "", reset: !lane.aligned });
    }
  };

  const restartLane = (lane, why) => {
    if (!lane || st.finished || lane.released || lane.done) return;
    // 网关在同一条 lane 内重试时，上一轮的半截正文已经上屏；新请求
    // 从零开始，必须先把这半截撤掉，否则重试成功也会拼成“半 + 全文”。
    if (!lane.text && !st.emitted) return;
    lane.text = "";
    lane.firstAt = 0;
    lane.textAt = 0;
    lane.lastAt = 0;
    lane.aligned = false;
    if (st.primary === lane) run.emitReset("", lane, why || "网关重试");
  };

  const startLane = (lane) => {
    if (!lane || st.finished || lane.started || lane.done || lane.released) return false;
    if (st.active >= MAX_ACTIVE_LANES) return false;
    lane.started = true;
    st.active += 1;
    st.activePeak = Math.max(st.activePeak, st.active);
    lane.startedAt = now();
    if (!st.primary) st.primary = lane;
    gateway.call(lane.ref, Object.assign({}, req, {
      turn: lane.turn,
      // 调度器有备用线时由备用线接管；单线时仍要保留网关的瞬时重试，
      // 否则 OpenRouter 免费池一次 429/断流就直接把用户打断。
      retries: Math.max(0, Number(req.retries) || 0),
    }), {
      onDelta: (delta) => run.onText(lane, delta),
      onThink: (delta) => run.onThink(lane, delta),
      onRestart: (why) => restartLane(lane, why),
    }).then((result) => run.onDone(lane, result), (err) => run.onError(lane, err));
    return true;
  };

  const startNext = (except) => {
    for (const lane of st.lanes.values()) {
      if (lane === except || lane.started || lane.done || lane.released) continue;
      return startLane(lane);
    }
    return false;
  };

  // 15.0 对冲：只在主模型“一个字都还没出”时启用，避免主模型已经在流式输出
  // 时还白开一条线。两条同时活动，先出正文的那条赢，另一条物理掐掉。
  const hedge = () => {
    if (st.finished || st.hedgeStarted || st.lanes.size < 2) return false;
    const p = st.primary;
    if (!p || p.firstAt || p.done || p.released) return false;
    if (now() - p.startedAt < hedgeOf(t) - HEDGE_SLACK_MS) return false;
    if (st.active >= MAX_ACTIVE_LANES) return false;
    const next = Array.from(st.lanes.values()).find((x) => x !== p && !x.started && !x.done && !x.released);
    if (!next) return false;
    st.hedgeStarted = true;
    st.hedged += 1;
    if (h.onHedge) h.onHedge({ primary: p.ref, backup: next.ref, afterMs: Math.round(now() - p.startedAt) });
    return startLane(next);
  };

  const markSwitch = () => { st.switches += 1; };

  return { retire, closeLane, clean, releaseLane, releaseOthers, become, restartLane, startLane, startNext, hedge, markSwitch };
}
