import * as stream from "./impl/stream.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/stream.js";
export { manifest };

export function create() {
  return defineService(Object.assign({}, stream), { health: () => ({ ok: true }) });
}
