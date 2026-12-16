import * as parser from "./impl/parser.js";
import * as events from "./impl/events.js";
import * as consume from "./impl/consume.js";
import * as local from "./impl/local-opencode.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/parser.js";
export * from "./impl/events.js";
export * from "./impl/consume.js";
export * from "./impl/local-opencode.js";
export { manifest };

export function create(ctx) {
  const api = Object.assign(
    {},
    parser,
    events,
    consume,
    local.createLocalTransport({ clock: ctx.clock, log: ctx.log }),
  );
  return defineService(api, {
    dispose: () => { if (api.clearCaches) api.clearCaches(); },
    health: () => ({ ok: true }),
  });
}
