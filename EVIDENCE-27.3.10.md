# 证据 · 27.3.10（敏感框同长度换密漏检）

- 基线：`1651658`（27.3.9），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/field-watch.js:28,38` `r.secret ? "##" + r.raw.length : r.raw`，同长度变化相等。
- 修前红灯：`node qa/test-field-watch-hash.mjs` → exit 1，`✗ 同长度换密有新回执 []`、`✗ 回执带“已修改”语义`。
- 修复：`field-watch.js` 新增 `keyOf(r)`（敏感框 = `"##" + len + ":" + fnv1a(raw)`），`:39`/`:49` 改用 `keyOf`。
- 修后：`node qa/test-field-watch-hash.mjs` 6/6；`node qa/test-field-watch.mjs` 8/8；`npm test` 22/22；build/gates/contracts/audit 全过。
- 未验证：真机 Firefox 输入框端到端（ENV_MISSING）。
- 幻觉自查：文件行号、输出均实测。
