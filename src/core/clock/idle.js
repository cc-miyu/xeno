export function createIdle(cfg, ctl, clock, kids, after, drop) {
  return function idle(ms, onIdle) {
    const wait = Number(ms) > 0 ? Number(ms) : cfg.idleMs;
    let t = null;
    let armed = false;
    let last = clock();
    const disarm = () => { if (t) { drop(t); t = null; } };
    const tick = () => {
      t = null;
      if (!armed || ctl.signal.aborted) return;
      const gap = clock() - last;
      if (gap >= wait) { onIdle(); return; }
      // chunk 到达只更新 last，不重排计时器；计时器醒来再看剩余时间。
      t = after(Math.max(1, wait - gap), tick);
    };
    const arm = () => {
      if (!armed || t || ctl.signal.aborted) return;
      last = clock();
      t = after(wait, tick);
    };
    const stopSig = () => disarm();
    ctl.signal.addEventListener("abort", stopSig, { once: true });
    const clean = () => { disarm(); ctl.signal.removeEventListener("abort", stopSig); kids.delete(clean); };
    kids.add(clean);
    return {
      touch() { last = clock(); if (armed && !t) arm(); },
      start() { armed = true; last = clock(); arm(); },
      pause() { armed = false; disarm(); },
      stop() { armed = false; disarm(); },
      close() { armed = false; clean(); },
    };
  };
}
