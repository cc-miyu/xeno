import { later, cancelLater } from "../core/clock.js";

// 把一帧里几十个小 delta 压成一条消息。首字立刻发，之后每 16ms 发一次。
export function createCoalescer(emit, opt) {
  const o = opt || {};
  const gap = Math.max(4, Number(o.ms) || 16);
  const pending = new Map();
  let timer = null;
  let last = 0;

  const flush = (turnId) => {
    const box = pending.get(turnId);
    if (!box) return;
    pending.delete(turnId);
    if (box.t) emit("delta", { turnId, t: box.t });
    if (box.th) emit("think", { turnId, t: box.th });
    last = Date.now();
  };

  const flushAll = () => {
    for (const turnId of Array.from(pending.keys())) flush(turnId);
  };

  const arm = () => {
    if (timer) return;
    timer = later(gap, () => {
      timer = null;
      flushAll();
    });
  };

  return {
    delta(turnId, text) {
      if (!text) return;
      const box = pending.get(turnId) || { t: "", th: "" };
      box.t += text;
      pending.set(turnId, box);
      if (!timer && Date.now() - last >= gap) flush(turnId);
      arm();
    },
    think(turnId, text) {
      if (!text) return;
      const box = pending.get(turnId) || { t: "", th: "" };
      box.th += text;
      pending.set(turnId, box);
      if (!timer && Date.now() - last >= gap) flush(turnId);
      arm();
    },
    flush,
    flushAll,
    dispose() {
      if (timer) { cancelLater(timer); timer = null; }
      pending.clear();
    },
  };
}
