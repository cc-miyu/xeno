export function createFirstByte(cfg, ctl, kids, after, drop) {
  return function firstByte(ms, onHit) {
    const wait = Number(ms) > 0 ? Number(ms) : cfg.firstByteMs;
    let t = null;
    const clear = () => {
      drop(t);
      t = null;
      kids.delete(clear);
    };
    t = after(wait, () => {
      t = null;
      kids.delete(clear);
      if (!ctl.signal.aborted) onHit(wait);
    });
    kids.add(clear);
    return {
      hit() { clear(); },
      close() { clear(); },
    };
  };
}
