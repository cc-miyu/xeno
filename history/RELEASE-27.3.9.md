# Miyu 27.3.9

修按键回执的敏感框明文泄漏：`actions-press.js` 在回车后的「框里还有… / …发出去了」两句回执里直接用 `boxText(at)` 的原始值拼字符串，密码框、按名字识别的敏感框（api_key 等）会被抄进动作回执、聊天记录和模型上下文。

## 改动

- `src/services/browser.page/impl/actions-press.js`：引入 `read.js` 的 `isSecretField(at)`；敏感框的两条回执只报「（敏感输入不回读）」，普通框照旧显示内容（截 20 字）。
- 新增 `qa/test-press-secret.mjs`（6 项）：密码框未清空/已发出都不含明文、普通框保留内容、api_key 框不回读。

## 验证

红灯先复现（修前 3 项失败，输出 `框里还有「s3cret!」`、`「s3cret!」发出去了`、`框里还有「sk-live-123」`）；修后 6/6；`npm test` 21/21；build / gates 39 组 / contracts 13/13 / audit 0 fail。
