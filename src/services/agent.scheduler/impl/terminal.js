import { fail, nowMs as now, safeCall } from "../../../core/index.js";
import { laneStats, whyOf } from "./state.js";
import { ttftOf } from "./policy.js";

// 终态收口：一轮只会 resolve 或 reject 一次；半截正文不能冒充完成。
export function createTerminal(run) {
  const { st, req, reject, resolve } = run;

  const failAll = (last) => {
    if (st.finished) return;
    st.finished = true;
    run.clean();
    const parentCancel = !!(req.turn && req.turn.signal && req.turn.signal.aborted);
    if (parentCancel) { reject(fail("E_CANCEL", { message: "已停下" })); return; }
    if (st.emitted) {
      // 流已经上屏一半又断了，不能当“完成”返回：没有 tool_calls 的
      // 半截正文被主循环收下后，浏览器动作就丢了。保留 partial 给 UI，
      // 但把错误抛给上层，让调用方决定是否重试，而不是静默成功。
      const err = last && last.code
        ? fail(last.code, {
          status: last.status || 0,
          message: String(last.message || "流没有正常收尾"),
          partial: st.emitted,
          stage: last.stage || "调度",
        }, last)
        : fail("E_STREAM_CUT", { message: "流没有正常收尾", partial: st.emitted, stage: "调度" });
      reject(err);
      return;
    }
    const why = Array.from(st.lanes.values())
      .map((x) => x.ref + "：" + (x.error ? whyOf(x.error) : ((x.result && x.result.emptyWhy) || "空正文"))).join("；");
    // 所有候选都因为同一个原因失败时，不要把额度/钥匙错误统一包成
    // E_NET。否则用户看到“网络没通”，实际上只是免费池用完了。
    const laneErrs = Array.from(st.lanes.values()).filter((x) => x.error).map((x) => x.error);
    const sameCode = laneErrs.length && laneErrs.every((x) => x.code === laneErrs[0].code)
      ? laneErrs[0].code
      : "E_NET";
    reject(fail(sameCode, { message: "这一轮没有一条线接上（" + (why || "没有候选") + "）", stage: "调度" }, last));
  };

  const report = (lane) => {
    if (!lane) return;
    safeCall(run.t.record, lane.ref, ttftOf(lane, st.startedAt), Math.round(now() - st.startedAt), lane.text.length);
  };

  const done = (lane) => {
    if (st.finished) return;
    st.finished = true;
    run.clean();
    report(lane);
    const result = Object.assign({}, (lane && lane.result) || {});
    // 最终回答以网关返回的 content 为准；st.emitted 只是屏幕上已经出现的
    // 文本。最终全文比 partial 短、或等长但内容不同，必须让 UI 回退，
    // 不能继续拿旧 partial 当答案。
    const content = Object.prototype.hasOwnProperty.call(result, "content")
      ? String(result.content || "")
      : st.emitted;
    if (content !== st.emitted) run.emitReset(content, lane, "final");
    resolve(Object.assign({}, result, {
      content,
      model: result.model || (lane ? lane.ref : ""),
      reasoning: st.think || String(result.reasoning || ""),
      meta: Object.assign({}, result.meta || {}, {
        ttft: ttftOf(lane, st.startedAt),
        ms: Math.round(now() - st.startedAt),
        frames: Number(result.frames) || 0,
      }, laneStats(st)),
    }));
  };

  const finish = (lane) => {
    if (st.finished || st.primary !== lane) return;
    const content = String((lane.result && lane.result.content) || "");
    // onDone 已经把 lane.text 换成最终全文；这里必须拿 st.emitted 比，
    // 否则“边流边收”的最后一截会被当成已显示而吞掉。
    if (content && content.length > st.emitted.length) {
      lane.text = content;
      if (lane.aligned && content.startsWith(st.emitted)) run.emitDelta(content.slice(st.emitted.length));
      else run.align(lane, "");
    }
    done(lane);
  };

  return { failAll, report, done, finish };
}
