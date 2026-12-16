export const CACHE_TARGET = 0.96;
const MIN_STEADY = 24;

const ratio = (a, b) => (b > 0 ? Number((a / b).toFixed(6)) : 0);

// 缓存账本只做两件事：按上游 usage 记真实 token，按 cacheKey 区分冷启动/稳态。
// 请求命中 = cached>0；token 命中 = cached_tokens / input_tokens。两个口径分开，
// 避免“命中一个 token 也算 100%”的假高命中。
export function createCacheMeter(opt) {
  const target = Number(opt && opt.target) > 0 ? Number(opt.target) : CACHE_TARGET;
  const groups = new Map();
  const all = { requests: 0, hits: 0, inputTokens: 0, cachedTokens: 0 };
  const steady = { requests: 0, hits: 0, inputTokens: 0, cachedTokens: 0 };
  let coldStarts = 0;

  function note(key, usage) {
    const input = Math.max(0, Number(usage && usage.in) || 0);
    const cached = Math.min(input, Math.max(0, Number(usage && usage.cached) || 0));
    if (!input) return null;
    const group = String(key || "unknown");
    const seen = groups.get(group) || 0;
    groups.set(group, seen + 1);
    const cold = seen === 0;
    if (cold) coldStarts += 1;
    const hit = cached > 0;
    const bucket = cold ? null : steady;
    all.requests += 1;
    all.inputTokens += input;
    all.cachedTokens += cached;
    if (hit) all.hits += 1;
    if (bucket) {
      bucket.requests += 1;
      bucket.inputTokens += input;
      bucket.cachedTokens += cached;
      if (hit) bucket.hits += 1;
    }
    return { input, cached, hit, cold, rate: ratio(cached, input) };
  }

  function snapshot() {
    const hitRate = ratio(all.hits, all.requests);
    const tokenHitRate = ratio(all.cachedTokens, all.inputTokens);
    const steadyHitRate = ratio(steady.hits, steady.requests);
    const steadyTokenHitRate = ratio(steady.cachedTokens, steady.inputTokens);
    return {
      target,
      requests: all.requests,
      hits: all.hits,
      hitRate,
      tokenHitRate,
      inputTokens: all.inputTokens,
      cachedTokens: all.cachedTokens,
      steadyRequests: steady.requests,
      steadyHits: steady.hits,
      steadyHitRate,
      steadyTokenHitRate,
      coldStarts,
      // 96% 硬门禁同时看请求命中率和 token 命中率；单看请求会被“命中 1 个 token”
      // 骗成 100%，单看 token 又会把短会话的冷启动说得太惨。
      ok: steady.requests >= MIN_STEADY ? steadyHitRate >= target && steadyTokenHitRate >= target : null,
      tokenOk: steady.requests >= MIN_STEADY ? steadyTokenHitRate >= target : null,
      minSteady: MIN_STEADY,
    };
  }

  return { note, snapshot };
}
