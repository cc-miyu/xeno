import { fail } from "../../core/errors.js";
import { later, cancelLater } from "../../core/clock.js";
import { encodeArg } from "./encode.js";

export function createCall({ worker, pending, timeoutMs, isClosed, ops, nextId }) {
  return function call(op, args) {
    if (isClosed()) return Promise.reject(fail("E_WORKER_DOWN", { message: "隔离 Worker 已经销毁" }));
    if (!ops.has(op)) return Promise.reject(fail("E_SERVICE_OP", { message: "Worker 服务没有提供「" + String(op) + "」", stage: "worker" }));
    const id = "w" + nextId();
    const argSignals = new Map();
    const payload = encodeArg(Array.isArray(args) ? args : [], argSignals, id);
    return new Promise((resolve, reject) => {
      const cleanups = [];
      const cleanup = () => {
        while (cleanups.length) {
          try { cleanups.pop()(); } catch (e) { /* best-effort：监听器清理失败不能影响回包 */ }
        }
      };
      const box = { resolve, reject, timer: null, cleanup };
      pending.set(id, box);
      const timer = later(timeoutMs, () => {
        pending.delete(id);
        // 超时只 reject 主调用会让 Worker 里的 fetch 继续跑到网络层自己放弃；
        // 先把这次调用带的信号逐个 abort，再清监听器，底层请求才能真正停。
        for (const [, sid] of argSignals) {
          try { worker.postMessage({ type: "abort", id: sid }); } catch (e) { /* best-effort：worker 已死由 onerror 统一收尾 */ }
        }
        cleanup();
        reject(fail("E_TIMEOUT", { message: op + " 在隔离 Worker 里超时", stage: "worker" }));
      });
      box.timer = timer;
      try { worker.postMessage({ id, op, args: payload }); }
      catch (e) {
        cancelLater(timer);
        pending.delete(id);
        cleanup();
        reject(e && e.name === "DataCloneError"
          ? fail("E_WORKER_DOWN", { message: op + " 的参数不能跨 Worker 传输" })
          : fail("E_WORKER_DOWN", { message: op + " 发不进隔离 Worker", cause: e }));
        return;
      }
      // 主消息先发出去，再挂 abort 转发；signal 已经中止时补一条 abort，
      // Worker 会先收到主消息、后收到 abort，不会出现“abort 石沉大海”。
      for (const [signal, sid] of argSignals) {
        const relay = () => {
          if (isClosed()) return;
          try { worker.postMessage({ type: "abort", id: sid }); } catch (e) { /* best-effort：worker 已死由 onerror 统一收尾 */ }
        };
        if (signal.aborted) relay();
        else {
          signal.addEventListener("abort", relay, { once: true });
          cleanups.push(() => signal.removeEventListener("abort", relay));
        }
      }
    });
  };
}
