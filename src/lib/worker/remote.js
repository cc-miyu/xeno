import { fail } from "../../core/errors.js";
import { cancelLater } from "../../core/clock.js";
import { decodeError } from "./encode.js";
import { createCall } from "./call.js";

// B 侧隔离：同一个扩展 origin 里的独立 Worker。它没有 DOM、没有 storage、
// 没有 browser.tabs；失败只断这一根线，不拖垮后台 realm。
// 只允许无依赖、异步、可结构化克隆的服务进入这里。
export function createRemoteService(def, opt) {
  const o = opt || {};
  const factory = o.workerFactory || (typeof Worker === "function" ? (url) => new Worker(url) : null);
  const url = o.url || "";
  if (!factory || !url) return null;
  let worker;
  try { worker = factory(url); } catch (e) { throw fail("E_WORKER_DOWN", { message: "隔离 Worker 起不来：" + (e && e.message) }); }
  let seq = 0;
  let closed = false;
  const pending = new Map();
  const timeoutMs = o.timeoutMs === undefined ? 30000 : o.timeoutMs;

  const rejectAll = (e) => {
    for (const p of pending.values()) {
      if (p.timer) cancelLater(p.timer);
      if (p.cleanup) p.cleanup();
      p.reject(e);
    }
    pending.clear();
  };

  worker.onmessage = (ev) => {
    const m = ev && ev.data || {};
    if (m.type === "abort") return;
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (p.timer) cancelLater(p.timer);
    if (p.cleanup) p.cleanup();
    if (m.ok) p.resolve(m.value);
    else p.reject(decodeError(m.error));
  };
  worker.onerror = (ev) => {
    if (closed) return;
    closed = true;
    const err = fail("E_WORKER_DOWN", { message: "隔离 Worker 崩了：" + String((ev && ev.message) || "") });
    rejectAll(err);
    try { worker.terminate(); } catch (e) { /* best-effort：Worker 已经死掉，terminate 不再有意义 */ }
    // 内核收到这个回调后把 service 状态置为 down；detail.ok=false 不能
    // 单独承担状态表达，否则 health 会继续显示 ready。
    if (typeof o.onDown === "function") {
      try { o.onDown(err); } catch (e) { /* best-effort：状态回调不能影响崩溃清理 */ }
    }
  };

  const OPS = new Set(def.manifest.provides);
  const call = createCall({
    worker, pending, timeoutMs, ops: OPS,
    isClosed: () => closed,
    nextId: () => ++seq,
  });

  const api = {};
  for (const op of def.manifest.provides) api[op] = (...args) => call(op, args);

  return {
    api,
    handle: (op, args) => call(op, args),
    health: () => ({ ok: !closed, pending: pending.size }),
    dispose() {
      if (closed) return;
      closed = true;
      rejectAll(fail("E_WORKER_DOWN", { message: "隔离 Worker 已经销毁" }));
      try { worker.terminate(); } catch (e) { /* best-effort：已经死掉的 Worker 不能再报错 */ }
    },
    abort(reason) {
      if (closed) return;
      rejectAll(fail("E_CANCEL", { message: reason || "隔离 Worker 被中止" }));
      try { worker.terminate(); } catch (e) { /* best-effort：中止时 Worker 可能已自行退出，terminate 失败不影响拒绝在途调用 */ }
      closed = true;
    },
  };
}

export function workerUrlOf(services, file) {
  const b = services && services.browser;
  return b && b.runtime && typeof b.runtime.getURL === "function" ? b.runtime.getURL(file) : "";
}
