import { DEFAULTS } from "./clock/timers.js";
import { createTurn } from "./clock/turn.js";
import { after } from "./clock/timers.js";
export { DEFAULTS, nowMs, pendingTimers, later, cancelLater, flushTimers } from "./clock/timers.js";

export function createClock(opt) {
  const cfg = Object.assign({}, DEFAULTS, opt || {});
  return {
    cfg,
    turn: createTurn(cfg),
    sleep: (ms) => new Promise((r) => { after(ms, r); }),
  };
}
