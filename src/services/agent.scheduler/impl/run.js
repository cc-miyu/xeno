import { createEmitter } from "./emitter.js";
import { createLaneOps } from "./lanes.js";
import { createEvents } from "./events.js";
import { createTerminal } from "./terminal.js";
import { createWatchdog } from "./watchdog.js";
import { makeRunState } from "./state.js";

// 一轮调度的装配：状态只建一次，行为由 lane/事件/终态/看门狗四块各自负责。
export function createRun(opts) {
  const run = {
    gateway: opts.gateway,
    clock: opts.clock,
    req: opts.req || {},
    h: opts.hooks || {},
    t: opts.tuning || {},
    resolve: opts.resolve,
    reject: opts.reject,
    st: makeRunState(),
  };

  Object.assign(run, createEmitter(run), createLaneOps(run), createTerminal(run), createEvents(run), createWatchdog(run));

  run.start = (refs) => {
    refs.forEach((ref, i) => {
      const lane = {
        ref, text: "", think: "", startedAt: 0, firstAt: 0, textAt: 0, lastAt: 0,
        done: false, result: null, error: null, turn: null, aligned: false,
        started: false, released: false,
      };
      run.st.lanes.set(ref, lane);
      lane.turn = run.clock.turn({
        turnMs: Number(run.t.turnMs) > 0 ? Number(run.t.turnMs) : 300000,
        abort: run.req.turn && run.req.turn.signal ? run.req.turn.signal : undefined,
      });
      if (i === 0) run.startLane(lane);
    });
    run.startTimers();
  };

  return run;
}
