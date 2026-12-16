import { cancelReader, later, cancelLater, nowMs as now, DEFAULTS } from "../../../core/index.js";

// SSE reader 只管字节：readNext 一定 settle，stop 能立刻收尾，idle 看住“有正文但不再吐字”。
export function createReader(body, opt) {
  const o = opt || {};
  const reader = body.getReader();
  // 空闲阈值只有 DEFAULTS.idleMs 一个真相源；调用方可按单次请求覆盖。
  const idleMs = Number(o.idleMs) > 0 ? Number(o.idleMs) : DEFAULTS.idleMs;
  let pendingRead = null;
  let idleTimer = 0;
  let lastByteAt = now();
  let stopped = false;

  const readNext = () => {
    if (stopped) return Promise.resolve({ done: true });
    return new Promise((resolve) => {
      let settled = false;
      const finish = (r) => {
        if (settled) return;
        settled = true;
        if (pendingRead === finish) pendingRead = null;
        resolve(r);
      };
      pendingRead = finish;
      try {
        const p = reader.read();
        if (p && typeof p.then === "function") p.then(finish, (e) => finish({ err: e }));
        else finish(p);
      } catch (e) {
        finish({ err: e });
      }
    });
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelReader(reader);
    if (pendingRead) pendingRead({ done: true });
  };

  // 有正文后连续 idleMs 没有新字节就按完成收尾；否则扩展会一直挂在 reader.read()。
  const armIdle = (saw, ended) => {
    lastByteAt = now();
    if (!saw || idleTimer || ended) return;
    const tick = () => {
      idleTimer = 0;
      if (ended || stopped) return;
      const gap = now() - lastByteAt;
      if (gap >= idleMs) {
        stop();
        return;
      }
      idleTimer = later(Math.max(1, idleMs - gap), tick);
    };
    idleTimer = later(idleMs, tick);
  };

  let abortListener = null;
  if (o.signal) {
    if (o.signal.aborted) stop();
    else {
      abortListener = () => stop();
      o.signal.addEventListener("abort", abortListener, { once: true });
    }
  }

  const cleanup = () => {
    if (idleTimer) cancelLater(idleTimer);
    if (abortListener && o.signal) o.signal.removeEventListener("abort", abortListener);
    cancelReader(reader);
  };

  return { readNext, stop, armIdle, cleanup, isStopped: () => stopped };
}
