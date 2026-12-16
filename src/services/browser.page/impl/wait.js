import { fail, later, cancelLater } from "../../../core/index.js";

// 等页面自己渲染完，模型不用盲猜时间，也不用每轮重读整页。
const WAIT_ATTRS = ["class", "style", "hidden", "aria-hidden", "disabled"];
// 条件不命中就订在页面的变化事件源上：DOM 一变立刻重判，没有轮询也没有固定节流。
// 每个 wait 是一个独立订阅者，被别的动作打断时由取消通道当场收口（不再等下一次 tick）。
export function makeWait({ d, hub, deepAll, shown, bodyText, candidates }) {
  return async function waitFor(args, ctl) {
    const a = args || {};
    const timeout = Math.max(100, Math.min(15000, Number(a.timeout_ms) > 0 ? Number(a.timeout_ms) : 5000));
    const want = String(a.text || "").trim();
    const sel = String(a.selector || "").trim();
    if (!want && !sel) throw fail("E_TOOL_ARGS", { message: "wait 需要 --text 或 --selector" });
    const t0 = Date.now();
    const until = t0 + timeout;

    return await new Promise((resolve, reject) => {
      let done = false;
      let timer = 0;
      let off = null;

      const cleanup = () => {
        if (timer) { cancelLater(timer); timer = 0; }
        if (off) { const f = off; off = null; f(); }
      };
      const finish = (err, value) => {
        if (done) return;
        done = true;
        cleanup();
        if (err) reject(err); else resolve(value);
      };
      const elapsed = () => Date.now() - t0;

      const check = () => {
        if (done) return;
        if (ctl && ctl.stop && ctl.stop()) {
          finish(fail("E_CANCEL", { message: "页面等待被停止了" }));
          return;
        }
        if (sel) {
          const hit = deepAll(d, sel, [], 40).filter(shown)[0];
          if (hit) {
            finish(null, "等到了选择器 " + sel + "（" + elapsed() + "ms）");
            return;
          }
        }
        if (want && bodyText().includes(want)) {
          finish(null, "等到了文字「" + want.slice(0, 40) + "」（" + elapsed() + "ms）");
          return;
        }
        if (Date.now() >= until) {
          finish(fail("E_TIMEOUT", { message: "等了 " + timeout + "ms 没等到 " + (sel ? "选择器 " + sel : "文字「" + want.slice(0, 40) + "」") + "。" + candidates() }));
        }
      };

      check();
      if (done) return;

      if (hub) off = hub.subscribe({ attrs: WAIT_ATTRS, onError: (e) => finish(e) }, () => check());
      if (ctl && ctl.onCancel) {
        const un = ctl.onCancel(() => check());
        const prev = off;
        off = () => { if (prev) prev(); un(); };
      }
      timer = later(Math.max(0, until - Date.now()), () => { timer = 0; check(); });
      // 先查 → 再订 → 再查一次：订阅前一刻已经发生的变化也能被抓到。
      check();
    });
  };
}