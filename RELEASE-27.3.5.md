# Miyu 27.3.5

这一版修复三处会破坏结果可信度的根因问题，并补齐对应回归；不改变既有权限、安全边界和低配包体预算。

## 1. QA strict 不再缺工具/解析失败时误报通过

- `qa/check.mjs` 在缺少 `dist`、外部 QA 工具、ESLint/Sonar 配置，或工具输出无法解析时，不再打“跳过”并算通过，统一计入 `fail`；`--json` 输出增加 `failures` 明细。
- `ruff` 仍按契约处理：未安装跳过，已安装则失败必须透传。
- 新增 `qa/test-qa-check.mjs` 回归，验证严格模式不因缺少工具或坏输出变绿。
- 存量 lint（SonarQube、安全规则、tsc 真缺陷、ruff）继续如实报失败，没有通过放宽规则或吞错伪装通过。

## 2. redirect-guard 缺失时 Worker fail-closed

- `src/lib/worker/spawn.js` 的 `createSpawner` 支持 `allowWorker`；`allowWorker: false` 时隔离服务调用 `spawn()` 直接返回 `null`。
- `src/entries/background.js` 传入 `allowWorker: Boolean(netGuard)`：`webRequest`/redirect-guard 不可用时不再继续启动 `net.worker`，避免公网 302 跳内网绕过守卫。
- 新增 `qa/test-guard-failclosed.mjs` 覆盖 guard 缺失与正常两条路径。

## 3. 点击新开标签页：识别、切页并给出回执

- 根因：B 站搜索页《熊猫人》的标题/封面/“立即观看”是 `<a target="_blank">`；点击确实触发了新标签页，但旧回执只观察原页 DOM/URL，下一次 `browser_read` 又读旧搜索页，模型误以为“没跳转”。
- 新增 `src/services/browser.tabs/impl/click-tabs.js`，在 `browser.tabs.ask` 外层只对可能新开页的动作（`click` / `dblclick` / `press` / 带 `submit` 的 `type`，含 `act` 内同义动作）比较动作前后标签列表；无新页且有同页 `URL → ` 证据时不轮询，只读动作零额外查询。
- 出现单个新标签页时切到前台、最多等待 1.2 秒加载完成，并在回执追加 `【新标签页】…下一步 read 读新页，不要还在旧页重复点`，同时写入 `meta.tabId` / `meta.newTabs`；多个新页只列 id/url 不自动切；查询/切换失败安全降级，不破坏原点击回执。
- 新增 `qa/test-click-tabs.mjs` 21 项断言覆盖动作分类、后台/已激活/多新页、异步新页轮询、无新页保真、只读跳过与纯函数。

## 4. 验证与发布

- 行为回归 `npm test`：17 / 17 个脚本通过（16 个 `qa/test-*.mjs` + `qa/gate-check.mjs`）。
- `node tools/build.mjs`、`node tools/gates.mjs`（39 组）、`node tools/contracts.mjs`（13/13）、`node tools/audit.mjs`（0 fail）全过；实际输出与包哈希见 `EVIDENCE-27.3.5.md`。
- 版本升到 27.3.5，重建标准与特权 XPI、runtime、源码包及安装/升级脚本；旧版 XPI/脚本不再与 27.3.5 混用。
