import { heatOf } from "./health.js";
import { createCatalogState } from "./state.js";
import { createResolve } from "./resolve.js";
import { createRoute } from "./route.js";
import { createPick } from "./pick.js";
import { createSnapshot } from "./snapshot.js";

export function createCatalog(opts) {
  const ctx = createCatalogState(opts);
  Object.assign(ctx, createResolve(ctx), createRoute(ctx), createPick(ctx));
  ctx.snapshot = createSnapshot(ctx);

  // 对外只暴露 UI / loop 真正用到的门；providersAll/providerList/bust/providerOf/
  // baseOf/keyOf/splitRef 仍是内部实现，不再出现在模块边界上。
  return {
    setOcModels: ctx.setOcModels, ocInfo: ctx.ocInfo, clearOcModels: ctx.clearOcModels,
    view: ctx.view, snapshot: ctx.snapshot, find: ctx.find, label: ctx.label,
    markBad: ctx.markBad, markOk: ctx.markOk, markLatency: ctx.markLatency, perfOf: ctx.perfOf,
    clearHealth: ctx.clearHealth, heatOf,
    rotateKey: ctx.rotateKey,
    route: ctx.route, usable: ctx.usable, pruneLanes: ctx.pruneLanes, pick: ctx.pick,
    visionCandidates: ctx.visionCandidates, candidateSet: ctx.candidateSet, next: ctx.next,
  };
}
