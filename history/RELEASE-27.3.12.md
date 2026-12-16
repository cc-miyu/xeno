# Miyu 27.3.12

修页面读取的可访问名泄漏：`read.js` 的 `byNativeLabel`/`labelOf` 之前把任意非 password 的 input value 当元素名字返回，`api_key`/`access_token` 等敏感文本框与敏感 textarea 的当前值会随 read / 编号列表进入模型上下文与聊天记录；普通文本框里已输入的文字也会被当名字。统一用 `isSecretField` 收口。

## 改动

- `src/services/browser.page/impl/read.js`：`byNativeLabel` 只在 `!isSecretField(el)` 且 input 类型为 `submit`/`button`/`reset`（以及原有 img/map）时取 value；`labelOf` 对敏感框跳过 `visibleText` 内容，兜底返回「密码框」/「敏感输入框」，不再回退 value。
- 新增 `qa/test-label-secret.mjs`（10 项）：敏感文本框/敏感 textarea 不回读值、普通文本框不把已输入文字当名字、密码框/aria-label/placeholder 与 submit/button 按钮 value 保持原行为。

## 验证

修前红灯 5 项（api_key/access_token/textarea 返回明文、普通文本框返回 hello）；修后 10/10；`npm test` 24/24；build / gates 39 组 / contracts 13/13 / audit 0 fail。
