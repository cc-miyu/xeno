# 证据 · 27.3.9（按键回执敏感框泄漏）

- 基线：`714b387`（27.3.8），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/actions-press.js:53` 用 `left.slice(0, 20)` / `was.slice(0, 20)` 拼回执；`was`/`left` 来自 `actions-common.js:35` `boxText()` 的原始值；文件未调用 `read.js:67` `isSecretField()`。
- 修前红灯：`node qa/test-press-secret.mjs` → exit 1，失败 3 项（输出含 `s3cret!`、`sk-live-123`）。
- 修复：`actions-press.js:2` 引入 `isSecretField`；`:53-57` 敏感框回执用「（敏感输入不回读）」，普通框行为不变。
- 修后：`node qa/test-press-secret.mjs` → 6 项全过 exit 0；`npm test` 21/21；build/gates/contracts/audit 全过。
- 未验证：真机 Firefox 按键端到端（ENV_MISSING）。
- 幻觉自查：修前输出与文件行号均来自本机实际命令。
