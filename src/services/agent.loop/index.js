import * as prompt from "../../lib/prompt.js";
import * as intent from "../../lib/intent/index.js";
import * as registry from "../../lib/tools/index.js";
import { defineService } from "../../core/index.js";
import { createTalk } from "./impl/loop/talk.js";
import { MAX_STEPS } from "./impl/control/task.js";
import manifest from "./service.json" with { type: "json" };

export { MAX_STEPS };
export { historyPlan, HISTORY_CHARS } from "./impl/control/history.js";
export { manifest };

// 装配就是装配：把控制面和说话面接起来，不额外造一层转发文件。
export function createLoop(deps) {
  const { talk, warmPlan } = createTalk(deps);
  return { talk, warmPlan, MAX_STEPS };
}

export function create(ctx) {
  const store = ctx.port("store.config");
  const executor = ctx.port("tool.executor");
  const catalog = ctx.port("model.catalog");
  const api = createLoop({
    getCfg: () => store.get(),
    executor,
    catalog,
    scheduler: ctx.port("agent.scheduler"),
    registry,
    prompt,
    intent,
    log: ctx.log,
  });
  return defineService(api, { health: () => ({ ok: true }) });
}
