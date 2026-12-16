import * as vision from "./impl/vision.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/vision.js";
export { manifest };

export function create(ctx) {
  const store = ctx.port("store.config");
  const api = vision.createVision({
    browser: ctx.services.browser,
    tabs: ctx.port("browser.tabs"),
    catalog: ctx.port("model.catalog"),
    gateway: ctx.port("transport.gateway"),
    net: ctx.port("net.fetch"),
    clock: ctx.clock,
    config: () => store.get(),
  });
  return defineService(api, {
    dispose: () => api.stopAll(),
    health: () => ({ ok: true, live: api.live().length }),
  });
}
