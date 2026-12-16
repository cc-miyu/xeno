import { splice } from "./align.js";

// 屏幕上的正文与思考只在这里落地；调度器其余部分只做状态判断。
export function createEmitter(run) {
  const { st, h } = run;

  const emitDelta = (text) => {
    if (!text) return;
    st.emitted += text;
    if (h.onDelta) h.onDelta(text, st.emitted);
  };

  const emitReset = (text, lane, reason) => {
    st.emitted = String(text || "");
    if (h.onReset) h.onReset(st.emitted, st.emitted, { model: lane.ref, reason: reason || "" });
    else if (h.onDelta) h.onDelta(st.emitted, st.emitted);
  };

  const emitThink = (text) => {
    if (!text) return;
    st.think += text;
    if (h.onThink) h.onThink(text, st.think);
  };

  const align = (lane, reason) => {
    const fit = splice(st.emitted, lane.text);
    if (fit.mode === "append") {
      lane.aligned = true;
      emitDelta(fit.text);
    } else if (fit.mode === "reset") {
      lane.aligned = true;
      emitReset(fit.text, lane, reason);
    } else {
      lane.aligned = false;
    }
  };

  return { emitDelta, emitReset, emitThink, align };
}
