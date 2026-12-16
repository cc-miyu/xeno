# 证据 · 27.3.16（press 自动聚焦漏掉 input/textarea）

- 基线：`3581778`（27.3.15），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/actions-press.js:21` `const boxes = Array.from(d.querySelectorAll("[contenteditable]")).filter(isEditHost);` 只收集 contenteditable，普通 input/textarea 永远不进候选。
- 修前红灯：`node qa/test-press-autofocus.mjs` → exit 1，失败 6 项；实际输出 activeElement `BODY`、keys `0`、回执 `按了\n（焦点不在框上，先 type 到框里）`。
- 修复：`actions-press.js:2` 引入 `isShown/isActionable`；`:11-19` 新增 `editableBoxes(d)`（排除复选框/按钮/隐藏域/禁用/inert/不可见）；`:35` 改用 `editableBoxes(d)`。
- 修后：`node qa/test-press-autofocus.mjs` 14/14；`npm test` 28/28；build/gates/contracts/audit 全过。
- 未验证：真 Firefox 键盘事件端到端（ENV_MISSING）。
- 幻觉自查：初版新回归把提示文案断言写成「多行框」与实际「天生多行」不符，已修正断言（未改既有测试）后才转绿；既有测试/门禁/契约/基线未改。
