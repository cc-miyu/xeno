import { defineService, fail } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export { manifest };

// 这个服务只在 Worker 里跑。主 realm 的 create 只留一个明确的死门：
// 没有 Worker 的测试/环境启动不炸整栏，但调用会得到 E_WORKER_DOWN，不偷偷退回本地。
export function create() {
  const dead = () => { throw fail("E_WORKER_DOWN", { message: "net.fetch 只在隔离 Worker 里运行" }); };
  return defineService({ fetchText: dead, search: dead, postJSON: dead });
}
