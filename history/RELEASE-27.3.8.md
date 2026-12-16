# Miyu 27.3.8

这一版修敏感输入框的观测回显：密码框和其它敏感框只报「变没变」，不再把框里的明文写进动作回执。

## 1. 敏感框回执泄漏（根因）

- `src/services/browser.page/impl/read.js` 里 `isSecretField(el)` 是敏感字段的唯一判据（password / hidden / 名字或 autocomplete 含 pass、pwd、secret、token、key、auth 等）。
- 但 `src/services/browser.page/impl/field-watch.js:14` 自写了一条更窄的判定 `el.tagName === "INPUT" && el.type === "password"`，且 `:41` 在拼变化行时用的是 `r.raw`（原始值），没有用掩码后的值。文件头第 9 行注释明确写着「密码框只报“变没变”，不回读内容：回执会进聊天记录，也会进模型上下文」。
- 修复前实测（`qa/test-field-watch.mjs` 首跑）：密码框回执输出 `框「密码」→ s3cret!`；`name="api_key"` 的文本框输出 `框「api_key」→ sk-b`；3 项红灯。

## 2. 改动（单文件）

- `field-watch.js`：改从 `read.js` 引入 `isSecretField`，`read()` 的 `secret` 直接用它；`diff()` 输出时敏感框只写「已修改（不回读）」/「已清空」，普通框照旧写「→ 新值」。没有新增第二条判据。

## 3. 回归与门禁

- 新增 `qa/test-field-watch.mjs`（8 项）：密码框变化有回执但不含明文/旧值、敏感名字框不回读、普通框仍报新值、清空敏感框只说已清空、值没变不出回执。
- `npm test` 20/20；`node tools/build.mjs` 版本 27.3.8；`node tools/contracts.mjs` 13/13；`node tools/gates.mjs` 39 组全过；`node tools/audit.mjs` 0 fail。
- 未改既有测试脚本、门禁阈值、契约判定、安全策略。
