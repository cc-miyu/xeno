import { fail } from "../errors.js";

export function createRun(cfg, ctl, clock, kids, later, cancelLater, whyOf) {
  return async function run(fn, opt) {
    const q = opt || {};
    // run 自带唯一计时器；不再借 step 建第二层子控制器。
    // 计时器必须先于 doer 挂上：doer 自己也可能 setTimeout(hardMs)，
    // 晚挂会让它先醒，单步超时语义就变了。
    const hard = Number(q.hardMs) > 0 ? Number(q.hardMs) : (Number(q.expectMs) > 0 ? Number(q.expectMs) : (Number(cfg.requestMs) > 0 ? Number(cfg.requestMs) : 20000));
    const timeoutMsg = () => (q.what || "这一步") + " 超过 "
      + (Math.round(hard / 100) / 10) + " 秒没回来，掐了";
    const child = new AbortController();
    let stepWhy = "";
    let timer = null;
    let armed = true;
    const relay = () => { if (!child.signal.aborted) child.abort(); };
    if (ctl.signal.aborted) relay();
    else ctl.signal.addEventListener("abort", relay, { once: true });
    const clean = () => {
      armed = false;
      if (timer) { cancelLater(timer); timer = null; }
      ctl.signal.removeEventListener("abort", relay);
      kids.delete(clean);
    };
    kids.add(clean);

    const guard = new Promise((_, rej) => {
      timer = later(hard, () => {
        if (!armed) return;
        armed = false;
        stepWhy = "step";
        if (!child.signal.aborted) child.abort();
        rej(fail("E_TIMEOUT", { message: timeoutMsg(), stage: q.stage || "" }));
      });
    });

    let work;
    try {
      if (child.signal.aborted) {
        const early = new Error("aborted");
        early.name = "AbortError";
        throw early;
      }
      const value = fn(child.signal);
      if (!value || typeof value.then !== "function") {
        clean();
        guard.catch(() => {});
        return value;
      }
      work = Promise.resolve(value);
    } catch (e) {
      work = Promise.reject(e);
    }

    try {
      return await Promise.race([work, guard]);
    } catch (e) {
      if (e && e.name === "AbortError") {
        const reason = stepWhy || whyOf();
        if (reason === "step" || reason === "turn") {
          throw fail("E_TIMEOUT", { message: timeoutMsg(), stage: q.stage || "" });
        }
        throw fail("E_CANCEL", { message: "已停下" });
      }
      throw e;
    } finally {
      clean();
      work.then(() => {}, () => {});
      guard.catch(() => {});
    }
  };
}
