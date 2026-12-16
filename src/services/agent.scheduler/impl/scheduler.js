import { fail } from "../../../core/index.js";
import { createRun } from "./run.js";
import { refsOf } from "./policy.js";

// 两档替补：race 模式延迟起跑，非 race 按 hedgeMs；两条同时活动，
// 先出正文的留下，另一条物理取消。调度规则在 policy.js，文本对齐在 align.js。
export function createScheduler(opt) {
  const o = opt || {};
  const gateway = o.gateway;
  const clock = o.clock;

  function call(candidates, req, hooks, tuning) {
    const refs = refsOf(candidates, tuning && tuning.lanes);
    if (!refs.length) return Promise.reject(fail("E_NO_KEY", { message: "没有可用的模型" }));
    return new Promise((resolve, reject) => {
      const run = createRun({ gateway, clock, req, hooks, tuning, resolve, reject });
      run.start(refs);
    });
  }

  return { call };
}
