import { fail } from "./errors.js";

// 服务只认一张脸：api 是它自己的实现，handle 是内核唯一能调用的门。
// args 永远是数组；服务内部不接触别的服务实例，只拿 ctx.port 的窄端口。
export function defineService(api, extra) {
  const x = extra || {};
  const pending = new Set();

  // 本地服务没有 Worker 的 onerror 闸门，dispose/abort 必须自己把在途 Promise
  // 收掉；否则 UI 在卸载/换实现后 await 的调用会永久 pending。
  function track(out) {
    if (!out || typeof out.then !== "function") return out;
    let entry;
    const p = new Promise((resolve, reject) => {
      entry = { reject };
      pending.add(entry);
      Promise.resolve(out).then(
        (v) => { pending.delete(entry); resolve(v); },
        (e) => { pending.delete(entry); reject(e); },
      );
    });
    // 调用方可能已经不再等待（例如卸载）；内部保留一次拒绝处理，避免
    // “服务已经取消”本身再冒成未处理 rejection。调用方的 await 仍会收到拒绝。
    p.catch(() => {});
    return p;
  }

  function cancel(message) {
    if (!pending.size) return;
    const e = fail("E_CANCEL", { message });
    for (const entry of pending) {
      try { entry.reject(e); } catch (err) { /* best-effort：已经 settle 的条目不能影响其他条目 */ }
    }
    pending.clear();
  }

  return {
    api,
    handle(op, args) {
      const fn = api && api[op];
      if (typeof fn !== "function") {
        throw fail("E_SERVICE_OP", { message: "服务没有提供「" + String(op) + "」", stage: "内核" });
      }
      const argv = Array.isArray(args) ? args : (args === undefined ? [] : [args]);
      return track(fn.apply(api, argv));
    },
    on(topic, fn) {
      return typeof x.on === "function" ? x.on(topic, fn) : () => {};
    },
    snapshot() {
      return typeof x.snapshot === "function" ? x.snapshot() : null;
    },
    restore(s) {
      if (typeof x.restore === "function") x.restore(s);
    },
    health() {
      return typeof x.health === "function" ? x.health() : { ok: true };
    },
    dispose() {
      if (typeof x.dispose === "function") x.dispose();
    },
    cancel(message) {
      cancel(message || "服务被销毁");
    },
    abort(reason) {
      if (typeof x.abort === "function") x.abort(reason);
    },
  };
}
