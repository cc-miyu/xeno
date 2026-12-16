import { createScheduler } from "./impl/scheduler.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export { manifest };
export { createScheduler };

export function create(ctx) {
  const gateway = ctx.port("transport.gateway");
  const scheduler = createScheduler({ gateway, clock: ctx.clock, log: ctx.log });
  // 对外只给一个 call 门；工厂函数仍导出给单测，但不进宿主接口。
  return defineService({ call: scheduler.call }, {
    health: () => ({ ok: true }),
  });
}
