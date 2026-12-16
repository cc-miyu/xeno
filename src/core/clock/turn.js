import { createFirstByte } from "./first-byte.js";
import { createIdle } from "./idle.js";
import { createRun } from "./run.js";
import { createStep } from "./step.js";
import { after, clock, drop, later, cancelLater, noop, signalOf } from "./timers.js";

export function createTurn(cfg) {
  return function turn(o) {
    const limit = o && o.turnMs !== undefined ? Number(o.turnMs) : cfg.turnMs;
    // 独立工具调用不需要整轮预算；turnMs=0 时不读时钟、也不挂总 timer。
    const t0 = limit > 0 ? clock() : 0;
    const ctl = new AbortController();
    let why = "";
    let timer = null;
    const kids = new Set();
    const whyOf = () => why;

    const stopTimer = () => { drop(timer); timer = null; };
    const armTimer = () => {
      if (limit <= 0) return;
      stopTimer();
      timer = after(Math.max(0, limit - (clock() - t0)), () => kill("turn"));
    };
    const kill = (reason) => {
      if (ctl.signal.aborted) return;
      why = reason;
      stopTimer();
      ctl.abort();
    };
    armTimer();

    const ext = signalOf(o && o.abort);
    const onExt = () => kill("user");
    if (ext) {
      if (ext.aborted) kill("user");
      else ext.addEventListener("abort", onExt, { once: true });
    }

    const api = {
      signal: ctl.signal,
      get reason() { return why; },
      left: () => (limit > 0 ? Math.max(0, limit - (clock() - t0)) : Infinity),
      elapsed: () => clock() - t0,
      deadline: limit > 0 ? Date.now() + limit : 0,
      pending: () => kids.size,
      stop: () => kill("user"),
      abort: (reason) => kill(reason || "close"),
      // turnMs 是一轮的总预算，不是“多久没说话就超时”。流式每个 chunk 都 touch
      // 不能每次都 clearTimeout + setTimeout。
      touch: noop,
      firstByte: createFirstByte(cfg, ctl, kids, after, drop),
      step: createStep(cfg, ctl, clock, kids, after, drop, whyOf),
      idle: createIdle(cfg, ctl, clock, kids, after, drop),
      run: createRun(cfg, ctl, clock, kids, later, cancelLater, whyOf),
      close() {
        if (!ctl.signal.aborted) { why = why || "close"; ctl.abort(); }
        stopTimer();
        if (ext) ext.removeEventListener("abort", onExt);
        kids.forEach((fn) => { try { fn(); } catch (e) { /* best-effort：清干净就行 */ } });
        kids.clear();
      },
    };
    return api;
  };
}
