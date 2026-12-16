# 证据 · 27.3.12（labelOf 敏感框值泄漏）

- 基线：`4f650dd`（27.3.11），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/read.js:163` `if (tag === "input" && String(el.type || "").toLowerCase() !== "password") return normName(el.value);` 只排除 password；`:177-193` `labelOf` 的 visibleText 与末尾兜底也只认 password，`isSecretField` 未参与，导致 api_key/token/access_token 文本框与敏感 textarea 把值当可访问名。
- 修前红灯：`node qa/test-label-secret.mjs` → exit 1，失败 5 项；实际输出 `"sk-live-123"`、`"tok-abc"`、`"sk-textarea"`、`"hello"`。
- 修复：`read.js` `byNativeLabel` 改为 `!isSecretField(el)` 且 input 类型限定 submit/button/reset；`labelOf` 计算 `const secret = isSecretField(el)`，secret 时 `content = ""`，兜底按 type 返回「密码框」或「敏感输入框」。
- 修后：`node qa/test-label-secret.mjs` 10/10；`node qa/test-label.mjs` exit 0；`npm test` 24/24；build/gates/contracts/audit 全过。
- 未验证：真机 Firefox 页面读取端到端（ENV_MISSING）。
- 幻觉自查：先写并运行新回归得红灯后再改码；改动只涉及 read.js 与新增回归；既有测试/门禁/契约/基线未改。
