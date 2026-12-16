import * as gw from "./impl/gateway.js";
import { defineService } from "../../core/index.js";
import manifest from "./service.json" with { type: "json" };
import contract from "./contracts.json" with { type: "json" };
import { checkArgs } from "../../lib/op-contract.js";

export * from "./impl/gateway.js";
export { manifest };

export function create(ctx) {
  const store = ctx.port("store.config");
  const catalog = ctx.port("model.catalog");
  const local = ctx.port("transport.local");
  const api = gw.createGateway({
    catalog,
    clock: ctx.clock,
    local,
    sse: { events: local.events, consume: local.consume, parseCompletion: local.parseCompletion, whyEmpty: local.whyEmpty },
    config: () => store.get(),
    log: ctx.log,
  });
  const call = api.call;
  api.call = async (modelId, req, hooks) => {
    checkArgs("transport.gateway", contract, "call", [modelId, req, hooks]);
    return call(modelId, req, hooks);
  };
  return defineService(api, { health: () => ({ ok: true }) });
}
