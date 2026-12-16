import { createClock, safeCall } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { createReply } from "./relay/reply.js";
import { createExec } from "./relay/exec.js";
import { createQueue } from "./relay/queue.js";
import { createAttach } from "./relay/attach.js";
import { createLoop } from "./relay/loop.js";

export function createRelay(deps) {
  const { getCfg, executor, registry, log } = deps;
  const clock = deps.clock || createClock();
  const sleep = (ms) => clock.sleep(ms);
  let stopped = false;
  let running = false;
  let state = "off";
  let ctrl = null;
  const canceled = new Set();
  const activePlans = new Map();
  const postReply = createReply(log);
  const exec = createExec({ executor, postReply, log, canceled, activePlans });
  const { enqueue, cancelCommand, queue } = createQueue({
    getCfg, clock, registry, executor, log, canceled, activePlans,
    isStopped: () => stopped, postReply, exec,
  });
  const attach = createAttach({
    clock, log, enqueue, cancelCommand,
    isStopped: () => stopped,
    setState: (v) => { state = v; },
    setCtrl: (v) => { ctrl = v; },
  });
  const loop = createLoop({
    getCfg, sleep, attach, log,
    isStopped: () => stopped,
    setState: (v) => { state = v; },
    setRunning: (v) => { running = v; },
  });

  return {
    start() {
      if (running) return this;
      stopped = false;
      running = true;
      loop().catch((e) => {
        running = false;
        state = "off";
        if (!stopped) log.warn("relay loop failed", { code: coerce(e, "E_NET").code });
      });
      return this;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      queue.length = 0;
      for (const plan of activePlans.values()) {
        if (plan.turn) safeCall(() => plan.turn.close());
      }
      activePlans.clear();
      canceled.clear();
      if (ctrl) {
        ctrl.abort();
        ctrl = null;
      }
    },
    get state() { return state; },
  };
}
