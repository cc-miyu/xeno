import * as config from "./impl/config.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };

export * from "./impl/config.js";
export { manifest };

function memory() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? { [k]: m.get(k) } : {}; },
    async set(o) { for (const [k, v] of Object.entries(o || {})) m.set(k, v); },
    async remove(k) { m.delete(k); },
  };
}

export function create(ctx) {
  const storage = (ctx.services && ctx.services.storage) || memory();
  const seed = ctx.services && ctx.services.seed;
  const store = config.createStore(storage, "miyu.cfg", { seed, log: ctx.log });
  let current = config.coerceConfig({});
  const api = Object.assign({}, config, {
    get: () => current,
    load: async () => { current = await store.load(); return current; },
    save: async (patch) => {
      current = await store.save(Object.assign({}, current, patch || {}));
      return current;
    },
    reset: async () => { current = await store.reset(); return current; },
  });
  return defineService(api, { health: () => ({ ok: true }) });
}
