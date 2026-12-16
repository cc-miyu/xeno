# Miyu 27.3.16

修 press 自动聚焦只认 contenteditable：焦点在页面空白时按 Enter，页面只有一个普通 `<input>` / `<textarea>` 时不会被聚焦，按键派发到 body 后回执只说「焦点不在框上」，与注释承诺的“只有一个编辑框就聚焦它”不符。扩展为真正的可编辑框集合（文本类 input / textarea / contenteditable，排除禁用、隐藏与复选框等非文本控件）。

## 改动

- `src/services/browser.page/impl/actions-press.js`：引入 `isShown`/`isActionable`，新增 `editableBoxes(d)` 过滤可编辑框；自动聚焦改用 `editableBoxes(d)`，仍只在恰好 1 个时聚焦。
- 新增 `qa/test-press-autofocus.mjs`（14 项）：单个 input/textarea 自动聚焦并收到 keydown、contenteditable 保持原行为、两个 input 不猜、复选框/禁用框不算可编辑框。

## 验证

修前红灯 6 项（单 input/textarea 时焦点仍在 BODY、keydown=0、回执「焦点不在框上」）；修后 14/14；`npm test` 28/28；build / gates 39 组 / contracts 13/13 / audit 0 fail。
