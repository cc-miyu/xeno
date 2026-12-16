// 页面变化事件源：一个 MutationObserver 服务所有订阅者。
// 每个订阅者自带 need（attrs：自己关心的属性名单；onError：回调抛错时交给谁），
// 只收与自己相关的记录；订阅者之间不共享状态、不排队，一个回调抛错只进它自己的 onError。
// 这里只原样交 MutationRecord[]，不解释"变了什么"——解释是 wait / diff 各自的事。
export function createHub(d) {
  const w = d && d.defaultView ? d.defaultView : null;
  const subs = new Set();
  let hot = null;       // childList + characterData + subtree
  let cold = null;      // attributes：只在有订阅者点名属性时挂
  let coldKey = "";     // 属性观察的并集，只当性能细节，不作语义

  const live = () => !!(w && d && d.documentElement && typeof w.MutationObserver === "function");

  function deliver(list) {
    for (const sub of Array.from(subs)) {
      if (!subs.has(sub)) continue;
      const got = sub.attrs
        ? list.filter((m) => m.type !== "attributes" || sub.attrs.has(m.attributeName))
        : list.filter((m) => m.type !== "attributes");
      if (!got.length) continue;
      try {
        sub.fn(got);
      } catch (e) {
        if (sub.onError) sub.onError(e);
      }
    }
  }

  function syncCold() {
    if (!live()) return;
    const want = new Set();
    let any = false;
    for (const sub of subs) {
      if (!sub.attrs) continue;
      any = true;
      for (const a of sub.attrs) want.add(a);
    }
    const key = any ? Array.from(want).sort().join(",") : "";
    if (key === coldKey) return;
    if (cold) { cold.disconnect(); cold = null; }
    coldKey = key;
    if (!any) return;
    cold = new w.MutationObserver((list) => deliver(list));
    cold.observe(d.documentElement, { subtree: true, attributes: true, attributeFilter: Array.from(want) });
  }

  function subscribe(need, fn) {
    const sub = { fn, attrs: need && need.attrs ? new Set(need.attrs) : null, onError: need && need.onError };
    subs.add(sub);
    if (live()) {
      if (!hot) {
        hot = new w.MutationObserver((list) => deliver(list));
        hot.observe(d.documentElement, { subtree: true, childList: true, characterData: true });
      }
      if (sub.attrs) syncCold();
    }
    return function unsubscribe() {
      if (!subs.delete(sub)) return;
      if (subs.size) {
        if (sub.attrs) syncCold();
        return;
      }
      if (hot) { hot.disconnect(); hot = null; }
      if (cold) { cold.disconnect(); cold = null; }
      coldKey = "";
    };
  }

  return { subscribe, size: () => subs.size };
}