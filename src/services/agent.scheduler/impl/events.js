import { nowMs as now, fail, isMiyu } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";

// 网络回调只把 lane 的状态翻译成调度动作；正文对齐、终态收口共用一个装配点。

function createTextEvents(run) {
  const { st } = run;

  const onText = (lane, delta) => {
    if (st.finished || lane.done || lane.released) return;
    const text = typeof delta === "string" ? delta : String(delta || "");
    if (!text) return;
    // 每个 delta 只取一次时钟：lastAt / firstAt / textAt 用的是同一时刻。
    const at = now();
    lane.text += text;
    lane.lastAt = at;
    if (!lane.firstAt) lane.firstAt = at;
    // firstAt 是“任何首 token”，reasoning 也会写它；判断主模型有没有
    // 真正开口必须单独记正文时间，否则只流了思考的主线会把已完成的
    // 备用正文当成“主模型已开口”释放掉。
    if (!lane.textAt) lane.textAt = at;
    if (!st.primary) { run.become(lane, ""); return; }
    if (st.primary !== lane) {
      // 对冲线先出正文：主模型还一个字都没吐，直接换它；主模型已经开口，
      // 就掐掉这条白跑的线，绝不让两段正文在屏幕上打架。
      if (!st.primary.textAt && !st.primary.done && !st.primary.released) {
        run.markSwitch();
        run.become(lane, "hedge first");
      } else {
        run.releaseLane(lane, "主模型已经先出字");
      }
      return;
    }
    run.releaseOthers(lane, "主模型已经先出字");
    if (lane.aligned) run.emitDelta(text);
    else if (!st.emitted) { lane.aligned = true; run.emitDelta(text); }
    else run.align(lane, "");
  };

  const onThink = (lane, delta) => {
    if (st.finished || lane.done || lane.released) return;
    const text = typeof delta === "string" ? delta : String(delta || "");
    if (!text) return;
    const at = now();
    lane.think += text;
    lane.lastAt = at;
    if (!lane.firstAt) lane.firstAt = at;
    if (!st.primary) {
      run.become(lane, "");
      run.emitThink(text);
      return;
    }
    if (st.primary === lane) run.emitThink(text);
  };

  return { onText, onThink };
}

function createDoneEvent(run) {
  const { st } = run;
  return function onDone(lane, result) {
    if (lane.released || st.finished) return;
    lane.result = result || {};
    lane.done = true;
    run.retire(lane);
    if (String(lane.result.content || "")) lane.text = String(lane.result.content);
    if (st.primary && st.primary !== lane) {
      if (!st.primary.textAt && !st.primary.done && !st.primary.released && (lane.text || (lane.result.tool_calls && lane.result.tool_calls.length))) {
        run.markSwitch();
        run.become(lane, "hedge complete");
        run.done(lane);
      } else {
        run.releaseLane(lane, "备用先完成但主模型已开口");
      }
      return;
    }
    if (!st.primary) {
      if (lane.text || (lane.result.tool_calls && lane.result.tool_calls.length)) {
        run.become(lane, "");
        if (!lane.result.tool_calls || !lane.result.tool_calls.length) run.finish(lane);
        else run.done(lane);
      } else if (!run.startNext(lane)) {
        run.failAll(lane.error || fail("E_STREAM_CUT", { message: "候选都只回了空正文" }));
      }
      return;
    }
    if (st.primary !== lane) return;
    if (lane.text || (lane.result.tool_calls && lane.result.tool_calls.length)) {
      if (!lane.result.tool_calls || !lane.result.tool_calls.length) run.finish(lane);
      else run.done(lane);
      return;
    }
    // 主模型只回了理由/空正文时，已经起跑的备用不能因为 startNext()
    // 跳过 started 的 lane 而被一起判死。
    const backup = Array.from(st.lanes.values()).find((x) => x !== lane && x.started && !x.done && !x.released);
    if (backup) {
      run.markSwitch();
      run.become(backup, "主模型空正文");
      return;
    }
    st.primary = null;
    run.markSwitch();
    if (!run.startNext(lane)) {
      run.failAll(lane.error || fail("E_STREAM_CUT", { message: "主模型只回了空正文，备用也接不上" }));
    }
  };
}

function createErrorEvent(run) {
  const { st, req } = run;
  return function onError(lane, err) {
    if (lane.released || st.finished) return;
    lane.error = isMiyu(err) ? err : coerce(err, "E_NET");
    lane.done = true;
    run.retire(lane);
    if (req.turn && req.turn.signal && req.turn.signal.aborted) { run.failAll(lane.error); return; }
    if (st.primary !== lane && st.primary) return;
    if (st.primary === lane) {
      // 主模型失败时，如果对冲线已经起跑，先让它接管；旧逻辑把 primary
      // 置空后 startNext() 会返回 false，直接把仍在流式的备线也 failAll 掉。
      const backup = Array.from(st.lanes.values()).find((x) => x !== lane && x.started && !x.done && !x.released);
      if (backup) {
        run.become(backup, "主模型失败");
        return;
      }
      st.primary = null;
      run.markSwitch();
    }
    if (!run.startNext(lane)) run.failAll(lane.error);
  };
}

export function createEvents(run) {
  const { onText, onThink } = createTextEvents(run);
  return { onText, onThink, onDone: createDoneEvent(run), onError: createErrorEvent(run) };
}
