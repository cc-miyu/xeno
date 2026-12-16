import { createClock, fail } from "../../../core/index.js";
import { createCacheMeter } from "./cache.js";

// 网关共享状态：路由、缓存账本、降级结论都跟实例走，不跨盒继承。
export function createGatewayState(opt) {
  const o = opt || {};
  const catalog = o.catalog;
  const fetchImpl = o.fetch || ((...a) => fetch(...a));
  const clock = o.clock || createClock();
  const local = o.local;
  const sse = o.sse;
  if (!sse || !sse.events || !sse.consume || !sse.whyEmpty) throw fail("E_SERVICE_OP", { message: "transport.gateway 需要 SSE 编解码接口" });
  const log = o.log;
  const TRACE = o.trace || [];
  // 真实上游缓存账本：只记 usage 给出的 in/cached，不猜。
  const CACHE = createCacheMeter();
  const getCfg = typeof o.config === "function" ? o.config : () => ({});
  // 降级状态必须跟着网关实例走：换盒/换会话后不能继承上一轮“该层坏了”的结论。
  const DOWN = new Map();
  const downKey = (rt, layer) => String(rt && rt.base || "") + "|" + String(rt && rt.id || "") + "|" + layer;
  const isDown = (rt, layer) => DOWN.has(downKey(rt, layer));
  const setDown = (rt, layer) => {
    if (DOWN.size > 64) DOWN.clear();
    DOWN.set(downKey(rt, layer), true);
  };

  function hit(rt, status, ms, text, extra) {
    TRACE.push(Object.assign({
      at: Date.now(), model: rt ? rt.prov + "/" + rt.id : "", status, ms: Math.round(ms || 0),
      snippet: String(text || "").replace(/\s+/g, " ").slice(0, 120),
    }, extra || {}));
    if (TRACE.length > 20) TRACE.shift();
  }

  return { catalog, fetchImpl, clock, local, sse, log, TRACE, CACHE, getCfg, DOWN, downKey, isDown, setDown, hit };
}
