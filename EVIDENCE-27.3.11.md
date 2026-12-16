# 证据 · 27.3.11（type 动作敏感框回读）

- 基线：`a7ad265`（27.3.10），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/actions-write.js:44` `const secret = el.tagName === "INPUT" && String(el.type || "").toLowerCase() === "password";`，未用 `read.js:67` `isSecretField`。
- 修前红灯：`node qa/test-type-secret.mjs` → exit 1，失败 3 项；实际输出含 `（输入框现在是「sk-live-123」）`、`（「tok-abc」发出去了，框已清空）`。
- 修复：`actions-write.js:1` 之后新增 import `isSecretField`（内部无循环依赖），`:46` 改 `const secret = isSecretField(el);`。
- 修后：`node qa/test-type-secret.mjs` 5/5；`npm test` 23/23；build/gates/contracts/audit 全过。
- 未验证：真机 Firefox 输入端到端（ENV_MISSING）。
- 幻觉自查：先跑新回归得红灯后再改码；行号 `sed -n` 实测。
