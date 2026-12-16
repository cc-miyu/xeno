# Miyu 27.3.14

修 UI 工具 chip 的参数泄漏：`agent.loop` 发往前端的 `tool` start 事件带的是原始 args，侧栏 `toolChip` 点开后用 `brief(args, 60)` 原样展示，`browser_type` / `browser_clip` 的敏感 `text` 会直接出现在面板上。改为在唯一出口 `makeEmitTool` 按工具声明的 `secretArgs` 掩码。

## 改动

- `src/lib/text.js`：导出既有 `mask(v, keys)`，与 `brief` 共用同一份敏感参数掩码格式（不另写一套）。
- `src/services/agent.loop/impl/loop/helpers.js`：`makeEmitTool(registry)` 在 `safeCall` 前对 `arg.args` 按 `registry.toolOf(name).secretArgs` 做 `mask`，返回新对象不改原始 args。
- `src/services/agent.loop/impl/loop/talk.js`：`makeEmitTool(registry)` 传入注册表。
- 新增 `qa/test-emit-tool-secret.mjs`（8 项）：真实 registry 下 browser_type/browser_clip 的 text 被掩码且保留长度提示、非敏感参数保留、原始 args 未改、普通工具原样、缺键/无 args 不炸。

## 验证

修前红灯 3 项（事件里出现 `"text":"s3cret!"`、`"clip-secret"`）；修后 8/8；`npm test` 26/26；build / gates 39 组 / contracts 13/13 / audit 0 fail。
