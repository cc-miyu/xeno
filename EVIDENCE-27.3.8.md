# 证据 · 27.3.8

- 基线：`04f772c`（27.3.7），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/field-watch.js:14` 只认 `type==="password"`，绕开 `read.js:67` 的 `isSecretField`；`:41` 拼接回执用 `r.raw` 原文。
- 修复前复现（`node qa/test-field-watch.mjs`，exit 1）：
  - `✗ 密码框回执不含明文 / 框「密码」→ s3cret!`
  - `✗ 密码框回执说明不回读 / 框「密码」→ s3cret!`
  - `✗ 敏感名字框不回读 / 框「api_key」→ sk-b`
- 修复后：`node qa/test-field-watch.mjs` → 8 项全过，exit 0。
- 全量：`npm test` → 20/20；`node tools/build.mjs` → 27.3.8；`node tools/contracts.mjs` → 13/13 fails []；`node tools/gates.mjs` → 39 组全过；`node tools/audit.mjs` → fails []。
- 未验证：真 Firefox 端到端（ENV_MISSING）。
