export function createStep(cfg, ctl, clock, kids, after, drop, whyOf) {
  return function step(expectMs, hardMs, noTimer) {
    const child = new AbortController();
    const hard = Number(hardMs) > 0 ? Number(hardMs) : (Number(expectMs) > 0 ? Number(expectMs) : cfg.requestMs);
    const st0 = clock();
    let stepWhy = "";
    const relay = () => child.abort();
    if (ctl.signal.aborted) relay();
    else ctl.signal.addEventListener("abort", relay, { once: true });
    // run() 自带一个既 abort 又 reject 的 guard；再让 step 起第二个同样
    // 时长的 timer 只是白烧一次 clearTimeout/setTimeout。普通 step 仍自计时。
    const st = noTimer ? null : after(hard, () => { if (!child.signal.aborted) { stepWhy = "step"; child.abort(); } });
    const clean = () => { drop(st); ctl.signal.removeEventListener("abort", relay); kids.delete(clean); };
    kids.add(clean);
    return {
      signal: child.signal,
      get reason() { return stepWhy || whyOf(); },
      left: () => Math.max(0, hard - (clock() - st0)),
      hardMs: hard,
      cancel() { if (!child.signal.aborted) { stepWhy = "cancel"; child.abort(); } },
      close() { clean(); },
    };
  };
}
