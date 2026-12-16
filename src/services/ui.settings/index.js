import * as settings from "./impl/settings.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/settings.js";
export { manifest };

export function create() {
  return defineService(Object.assign({}, settings), { health: () => ({ ok: true }) });
}
