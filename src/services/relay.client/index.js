import * as relay from "./impl/client.js";
import { defineService, safeCall } from "../../core/index.js";
import * as registry from "../../lib/tools/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/client.js";
export { manifest };

export function create(ctx) {
  const store = ctx.port("store.config");
  const executor = ctx.port("tool.executor");
  const api = relay.createRelay({
    getCfg: () => store.get(),
    executor,
    registry,
    clock: ctx.clock,
    log: ctx.log,
  });
  api.status = () => api.state;
  return defineService(api, {
    dispose: () => safeCall(() => api.stop()),
    health: () => ({ ok: true }),
  });
}
