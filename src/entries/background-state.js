import { table } from "../lib/tools/index.js";

export function stateOf(host, cfg, health) {
  const snap = host.api("model.catalog").snapshot(cfg);
  return {
    cfg,
    providers: snap.providers,
    pool: snap.pool,
    tools: table(),
    oc: snap.oc,
    waits: host.api("store.config").WAITS,
    health: { lastError: (health && health.lastError) || null },
  };
}
