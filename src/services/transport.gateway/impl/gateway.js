import { createCall } from "./call.js";
import { once } from "./once.js";
import { createProbe } from "./probe.js";
import { createGatewayState } from "./state.js";
import { createWarm } from "./warm.js";
export { layerFromError, readError } from "./wire.js";

// 网关只做装配：状态、单次请求、调用编排、预热、探针各自成文件。
export function createGateway(opt) {
  const env = createGatewayState(opt);
  const call = createCall(env, once);
  return {
    call,
    warm: createWarm(env, once),
    cacheStats: () => env.CACHE.snapshot(),
    trace: () => env.TRACE.slice(),
    probe: createProbe(env),
    forgetDowngrades: () => env.DOWN.clear(),
    downgradesOf: () => new Map(env.DOWN),
  };
}
