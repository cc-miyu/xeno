import { fail } from "../../core/errors.js";
import { createRemoteService, workerUrlOf } from "./remote.js";

const MAX_MS = 3600000;

// 内核只认「给我一个 spawn 函数」。
// 什么算隔离、Worker 地址怎么取、超时多久——都是这一侧的策略；
// 换一种隔离（进程、iframe、远程）只改这里，内核不动。
export function createSpawner(opt) {
  const o = opt || {};
  const allowWorker = o.allowWorker !== false;
  const timeoutMs = o.timeoutMs === undefined ? 30000 : o.timeoutMs;
  if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > MAX_MS) {
    throw fail("E_SERVICE_BAD", { message: "timeoutMs 必须是 1 到 " + MAX_MS + " 之间的毫秒数" });
  }
  return function spawn(def, onDown) {
    // 没有装好 redirect-guard 时，隔离 Worker 必须整条关闭：
    // 网络层最终 URL 检查在请求返回之后，不能在 guard 缺失时还让请求先发出去。
    if (!allowWorker && def && def.manifest && def.manifest.isolation === "worker") return null;
    const url = workerUrlOf(o.platform, String((def && def.manifest && def.manifest.worker) || ""));
    if (!url) return null;
    return createRemoteService(def, { url, workerFactory: o.workerFactory, timeoutMs, onDown });
  };
}
