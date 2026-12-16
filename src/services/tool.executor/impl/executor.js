import { createClock, safeCall } from "../../../core/index.js";
import { createRun } from "./executor/run.js";

const HIST_MAX = 40;

export function createExecutor(io) {
  const o = io || {};
  const root = o.clock || createClock();
  const hist = [];

  const remember = (row) => {
    hist.push(row);
    if (hist.length > HIST_MAX) hist.shift();
    if (typeof o.onCall === "function") safeCall(o.onCall, row);
  };

  const run = createRun({ o, root, remember });

  function parallelSafe(name) {
    const cn = o.registry.canonical(name);
    const t = o.registry.toolOf(cn);
    // 并发只看显式元数据：声明 safe 才并发；没声明就不并发，避免误并发。
    return !!t && t.concurrency === "safe";
  }

  return {
    run,
    parallelSafe,
    history: () => hist.slice(),
  };
}
