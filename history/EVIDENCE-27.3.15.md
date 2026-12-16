# 证据 · 27.3.15（copy 动作复制敏感字段到剪贴板）

- 基线：`bf6f6d2`（27.3.14），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/content.js:57` `if (String(el.type || "").toLowerCase() === "password") throw ...`，与 `read.js:69` `isSecretField` 双口径。
- 修前红灯：`node qa/test-copy-secret.mjs` → exit 1，失败 4 项；实际输出 `{"ok":true,"data":{"text":"写入剪贴板 11 字"}}`，剪贴板收到 `"sk-live-123"`、`"tok-xyz"`。
- 修复：`content.js:8` 引入 `isSecretField`；`:57` 改 `if (isSecretField(el)) throw fail("E_TOOL_FAIL", { message: "敏感字段的值不写入剪贴板" });`。
- 修后：`node qa/test-copy-secret.mjs` 6/6；`npm test` 27/27；build/gates/contracts/audit 全过。
- 未验证：真 Firefox 剪贴板端到端（ENV_MISSING）。
- 幻觉自查：先用 jsdom 探针实测 `COPIED: "sk-live-123"`，再写回归跑红灯后改码；既有测试/门禁/契约/基线未改。
