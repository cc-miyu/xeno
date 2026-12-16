import * as gpu from "./impl/gpu.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/gpu.js";
export { manifest };

export function create() {
  return defineService(Object.assign({}, gpu), { health: () => ({ ok: true }) });
}
