# Miyu 27.3.15

修 copy 动作的敏感字段拦截漏洞：`content.js` 之前只判 `type === "password"`，`api_key` / `access_token` 等按名字判定的敏感 text 框与敏感 textarea 会被直接复制进系统剪贴板。改为统一走 `read.js` 的 `isSecretField`。

## 改动

- `src/services/browser.page/impl/content.js`：引入 `isSecretField`，copy 动作由 `type==="password"` 改为 `isSecretField(el)`，报错「敏感字段的值不写入剪贴板」。
- 新增 `qa/test-copy-secret.mjs`（6 项）：经 `installPageAgent` 真实 handle 链路验证 api_key 框、密码框、敏感 textarea 均拒绝复制且剪贴板未写入，普通文本框照常复制。

## 验证

修前红灯 4 项（api_key 实际写入剪贴板 `"sk-live-123"`、敏感 textarea 写入 `"tok-xyz"`）；修后 6/6；`npm test` 27/27；build / gates 39 组 / contracts 13/13 / audit 0 fail。
