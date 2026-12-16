// 合成层预算：低配最多 10 个临时层，高配 24 个。超过预算的动画照常跑，
// 但不再额外写 will-change；等前一批结束腾出名额，同一元素下一次动画再提层。
export function createLayers(profile) {
  const layers = new WeakMap();
  const promoted = new Set();
  const hold = (el, hint) => {
    const entry = layers.get(el);
    if (entry) {
      entry.n += 1;
      if (!entry.hint && hint && promoted.size < profile().layerBudget) {
        entry.hint = hint;
        el.style.willChange = hint;
        promoted.add(el);
      }
      return;
    }
    const prev = el.style.willChange;
    const use = hint && promoted.size < profile().layerBudget ? hint : "";
    if (use) {
      el.style.willChange = use;
      promoted.add(el);
    }
    layers.set(el, { n: 1, hint: use, prev });
  };
  const drop = (el) => {
    const entry = layers.get(el);
    if (!entry) return;
    entry.n -= 1;
    if (entry.n > 0) return;
    layers.delete(el);
    if (entry.hint) {
      el.style.willChange = entry.prev || "";
      promoted.delete(el);
    }
  };
  return { hold, drop };
}
