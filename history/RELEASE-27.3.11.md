# Miyu 27.3.11

修 type 动作的敏感框回读：`actions-write.js` 之前自己写 `el.type === "password"` 判定，按名字/自动填充命中的敏感框（api_key、token 等 text 框）会进入 withDiff 的「填了 <原文>」标签、「输入框现在是「…」」与提交清空后的「「…」发出去了」三处回执。

## 改动

- `src/services/browser.page/impl/actions-write.js`：引入 `read.js` 的 `isSecretField(el)` 替换本地窄判定，`secret` 掩码覆盖标签、回填回执与 `submitSaid`。
- 新增 `qa/test-type-secret.mjs`（5 项）：api_key 框不回读、密码框不回读且掩码标签在、普通框照常回显、敏感框提交清空后不带原文。

## 验证

修前红灯 3 项（实际输出 `（输入框现在是「sk-live-123」）`、`（「tok-abc」发出去了，框已清空）`）；修后 5/5；`npm test` 23/23；build / gates 39 组 / contracts 13/13 / audit 0 fail。
