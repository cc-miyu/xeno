# 证据 · 27.3.13（check 动作禁用控件假成功）

- 基线：`30db4af`（27.3.12），工作区干净。
- 根因（修前）：`src/services/browser.page/impl/actions-edit.js:19` `if (!!el.checked !== !!want) el.click();` 之前没有 `isActionable(el)` 拦截；`read.js:14` `isActionable` 已统一判定 disabled / aria-disabled / inert，但 check 未调用。
- 修前红灯：`node qa/test-check-disabled.mjs` → exit 1，失败 5 项；实际输出 `"勾上了 \"同意\""`、`"取消了 \"同意\""`、`"没报错"`。
- 修复：`actions-edit.js:16-17` 在类型校验后加 `if (!isActionable(el)) throw blocked(el);`（blocked 来自 actions-common.js）。
- 修后：`node qa/test-check-disabled.mjs` 8/8；`npm test` 25/25；build/gates/contracts/audit 全过。
- 未验证：真机 Firefox 禁用控件端到端（ENV_MISSING）。
- 幻觉自查：先复现探测（`RET: 勾上了 "同意" checked= false`），再写回归跑红灯，再改码；既有测试/门禁/契约/基线未改。
