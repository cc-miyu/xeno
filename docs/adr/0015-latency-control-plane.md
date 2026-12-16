# ADR 0015：低延迟控制面

## 背景

19.4.3 已把客户端能控的部分压到：0ms 双线抢跑、SSE 按网络 chunk 合批、不可见时暂停动效。20.0 要继续靠近“发送即反馈”，但不能把供应商机房的 prefill/decode 分离、MTP、MLA、FP8、连续批处理假装搬到浏览器里，也不能为了首字砍掉动效或交互。

## 决定

只做四段客户端可验证的链路：

1. **输入期**：输入停顿 700ms、文本 ≥4 字、非忙时，发一次 `prewarm`。后台用 `agent.loop.warmPlan` 算出与真正发送同源的 system + tools + cacheKey，交给 `transport.gateway.warm` 只发 1 token；同一前缀 30 秒内复用同一在途 Promise，最多 32 条。
2. **发送期**：显式 `miyu <命令>` 由 `agent.loop.talk` 直接进 `tool.executor`，不产生模型请求；命令写错只回明确错误，不偷偷回退到模型。
3. **首字期**：候选大于 1 时保留 0ms 双线抢跑，最多 2 条活动，先出正文者赢，另一条物理 abort；思考先到不算赢。
4. **输出期**：SSE 按网络 chunk 合批，首包不参与合流；UI 每帧一次 `appendData`。

## 边界

- `warm` 只预热稳定前缀，不发送本轮用户文本；真实缓存命中是“部分前缀命中”，不承诺整段命中。
- 预热失败不调用 `markBad`、不冷却模型；它只是没热身，不是模型坏了。
- 预热跟随用户在模型菜单里选中的线；选中的线不可用时不偷偷换线预热。
- 供应商是否计费、是否限流、是否接受 `prompt_cache_key`，由供应商决定。Zen 才发 `prompt_cache_key`；智谱/DeepSeek 走自动前缀缓存。
- 不使用假网关数据冒充真实 TTFT；`bench/latency.bench.mjs` 只比较调度策略。

## 后果

- 输入期多花 token 换首字，符合“token 预算不设限”的前提；但每次停顿最多一枪，并由 UI 去重。
- `localFast` 默认开，显式命令完全绕过模型；用户可在设置里关掉。
- 新增 `prewarm`、`localFast` 两个配置项，配置 schema 从 2 升到 3；旧配置原样迁移，默认都为 true。
- 回滚：设置里关 `prewarm` 只停输入期预热；关 `localFast` 恢复“命令也交给模型”的旧行为；两者都不改服务边界。
