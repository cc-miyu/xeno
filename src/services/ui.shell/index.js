import * as panel from "./impl/panel.js";
import { flip, push } from "../../lib/motion.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export { manifest };

export function create(ctx) {
  const stream = ctx.port("ui.stream");
  const settings = ctx.port("ui.settings");
  const gpu = ctx.port("ui.gpu");
  const api = {
    mountPanel: (env) => panel.mountPanel(Object.assign({}, env, {
      motion: { push, flip },
      stream,
      settings,
      gpu,
      log: ctx.log,
    })),
  };
  return defineService(api, {
    health: () => ({ ok: true }),
  });
}
