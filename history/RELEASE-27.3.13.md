# Miyu 27.3.13

修 check 动作对禁用控件的假成功：`actions-edit.js` 的 `check` 之前没走 `isActionable`，disabled / aria-disabled / inert 子树里的 checkbox、radio 调 `el.click()` 是规范级 no-op，却回执「勾上了 / 取消了」，模型会以为已操作成功。

## 改动

- `src/services/browser.page/impl/actions-edit.js`：在 checkbox/radio 类型校验之后、点击之前加 `if (!isActionable(el)) throw blocked(el);`（与指针族共用同一判定与报错）。
- 新增 `qa/test-check-disabled.mjs`（8 项）：disabled 勾上/取消、aria-disabled、inert 子树、disabled radio 均报「禁用」且状态不变；正常 checkbox 仍能勾上。

## 验证

修前红灯 5 项（回执 `勾上了 "同意"` / `取消了 "同意"`，disabled 框未报禁用）；修后 8/8；`npm test` 25/25；build / gates 39 组 / contracts 13/13 / audit 0 fail。
