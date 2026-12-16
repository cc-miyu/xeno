# 证据 · 27.3.14（工具事件 args 敏感参数泄漏到侧栏）

- 基线：`6d83e45`（27.3.13），工作区干净。
- 根因（修前）：`src/entries/background/handlers-chat.js:17` 的 tool 开始事件透传 `c`；`src/services/agent.loop/impl/loop/helpers.js:5` `makeEmitTool` 只 `safeCall(fn, arg)` 不掩码；`src/services/ui.shell/impl/panel-bubbles.js:72` 点击 chip 时 `tx.textContent = args ? brief(args, 60)` 未传 secret 名单；`src/lib/text.js:4` `brief` 第三参才是 secret。
- 修前红灯：`node qa/test-emit-tool-secret.mjs` → exit 1，失败 3 项；实际输出 `{"idx":3,"text":"s3cret!","nth":1}`、`{"action":"write","text":"clip-secret"}`。
- 修复：`src/lib/text.js:15` 导出 `mask`；`helpers.js:5` `makeEmitTool(registry)` 按 `tool.secretArgs` mask 出新的 `args`；`talk.js:15` 传 `registry`。
- 修后：`node qa/test-emit-tool-secret.mjs` 8/8；`npm test` 26/26；build/gates/contracts/audit 全过。
- 未验证：真 Firefox 侧栏点击 chip 端到端（ENV_MISSING）。
- 幻觉自查：先读 handlers-chat/tool-specs/local/protocol/panel-bubbles 确认事件链路与未脱敏，再写回归得红灯后改码；既有测试/门禁/契约/基线未改。
