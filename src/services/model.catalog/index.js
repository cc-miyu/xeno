import * as catalog from "./impl/catalog.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/catalog.js";
export { manifest };

export function create(ctx) {
  const store = ctx.port("store.config");
  return defineService(catalog.createCatalog({ endpoint: store.ENDPOINT, ocBase: store.OC_BASE }), {
    health: () => ({ ok: true }),
  });
}
