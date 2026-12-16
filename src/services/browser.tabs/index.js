import * as tabs from "./impl/tabs.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/tabs.js";
export { manifest };

export function create(ctx) {
  return defineService(tabs.createTabs(ctx.services.browser), { health: () => ({ ok: true }) });
}
