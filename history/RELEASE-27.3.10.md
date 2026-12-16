# Miyu 27.3.10

修敏感框变化检测的盲区：`field-watch.js` 快照/比对此前用 `"##" + raw.length` 当掩码，敏感框里换成同长度的新值（aaaa → bbbb）会被判成“没变化”，既不报回执也不提示。

## 改动

- `src/services/browser.page/impl/field-watch.js`：新增 `keyOf(r)`——普通框返回原值，敏感框返回长度 + 32 位 FNV-1a 指纹（只存内存快照，不进回执）；`snapshot()` 与 `diff()` 统一走 `keyOf`。
- 新增 `qa/test-field-watch-hash.mjs`（6 项）：快照不含明文、同长度换密出回执且不带明文、同值不出回执、普通框不回归。

## 验证

修前红灯 2 项（`同长度换密有新回执` 得到 `[]`）；修后 6/6；`npm test` 22/22；build / gates 39 组 / contracts 13/13 / audit 0 fail。
