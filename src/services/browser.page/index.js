import * as page from "./impl/content.js";
import { defineService, fail } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/content.js";
export { manifest };

export function create() {
  let agent = null;
  const api = {
    install(env) {
      agent = page.installPageAgent(env || {});
      return !!agent;
    },
    ping() { return agent ? agent.handle("ping", {}) : null; },
    handle(op, args) {
      if (!agent) throw fail("E_PAGE_GONE", { message: "页面脚本还没装" });
      return agent.handle(op, args);
    },
  };
  return defineService(api, {
    health: () => ({ ok: !!agent }),
    dispose: () => { agent = null; },
  });
}
