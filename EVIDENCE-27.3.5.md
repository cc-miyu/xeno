# 证据 · Xeno / Miyu 27.3.5

- 执行环境：Linux 云主机，仓库 `/home/user/work/miyu-sim`。
- 本版包含三组修复：
  1. `qa/check.mjs --strict` 缺工具/配置/解析失败误报通过（本地提交 `b441866`，已推 GitHub main `5cbac23`）。
  2. `redirect-guard` 缺失时 `net.worker` 未 fail-closed（同一提交）。
  3. 点击 `target="_blank"` / 脚本新开标签页未识别、未切页、无新页回执（本地提交 `e74c801`）。
- 用户截图证据：B 站搜索“末日熊猫人动画”结果页右侧 Xeno 对话显示 `browser_click` 好了多次，但页面停在搜索页；抓取真实搜索页 HTML 确认首条《熊猫人》标题/封面/“立即观看”均在 `<a href="https://www.bilibili.com/bangumi/play/ss21213" target="_blank">` 内，其中“立即观看”是嵌套在 `<a>` 内的 `<button>`。真实 Chromium 与缓存 Firefox（Playwright）实测真实点击与合成冒泡 `MouseEvent("click")` 都会新建标签页、旧搜索页留在前台。根因是旧点击回执只观察旧页 DOM/URL，不识别新标签页；下一次 `browser_read` 仍读旧搜索页。

## 本轮修复前后

- QA strict：`qa/check.mjs` 在缺 `dist`、缺外部 QA 工具、缺 ESLint/Sonar 配置、工具输出无法解析或解析器抛错时计入 `fail`，`--json` 增加 `failures`；新增 `qa/test-qa-check.mjs`。未放宽规则、未吞错、未改旧测试。
- guard fail-closed：`src/lib/worker/spawn.js` 的 `createSpawner` 支持 `allowWorker`；`src/entries/background.js` 传 `allowWorker: Boolean(netGuard)`，`webRequest`/redirect-guard 缺失时 worker 隔离服务 `spawn()` 返回 `null`，不创建 Worker；新增 `qa/test-guard-failclosed.mjs`。
- 点击新标签页：新增 `src/services/browser.tabs/impl/click-tabs.js`，`createTabs` 用 `createAskWithTabs(b, talk.ask, createClock({}))` 包装并暴露 `ask`。只对 `click` / `dblclick` / `press` / 带 `submit` 的 `type`（含 `act` 内同义动作）在动作前后比较 `browser.tabs.query({})`；无新页且有同页 `URL → ` 证据时不轮询；否则以 50ms 轮询最多 250ms 捕获异步登记的新页。单个新页：切到前台、最多等待 1.2s 加载完成，回执追加 `【新标签页】点击新开了标签页 [id] url（已切到这一页/已是当前页）；下一步 read 读新页，不要还在旧页重复点`，`meta` 写入 `tabId` / `newTabs`；多个新页：只列 id/url，不自动切页，提示 `browser_tab switch <id>` 再 read；查询/切换失败不破坏原点击回执；只读动作零额外 tabs 查询。新增 `qa/test-click-tabs.mjs` 21 项断言。

## 实测输出

```text
$ npm test
QA 回归：17 / 17 个脚本通过
（16 个 qa/test-*.mjs + qa/gate-check.mjs；含 test-click-tabs.mjs、test-qa-check.mjs、test-guard-failclosed.mjs）

$ node tools/build.mjs
✓ 版本 27.3.5 · bg.bundle.js 232.4KB · page.bundle.js 48.3KB · app.bundle.js 102.6KB · net.worker.js 18.5KB
✓ 清单 dist/manifest.json（可移植，无特权层）

$ node tools/build.mjs --privileged
✓ 版本 27.3.5 · bg.bundle.js 232.4KB · page.bundle.js 48.3KB · app.bundle.js 102.6KB · net.worker.js 18.5KB
✓ 清单 dist-priv/manifest.json（特权层已带）

$ node tools/gates.mjs
全过：39 组构建期检查
· 源码净变化：+138 行（18561 → 18699）
· 页面包 48.3KB / 软线 48KB（超软线 0.3KB，不拦，硬线 96KB）

$ node tools/contracts.mjs
{"version":"27.3.5","total":13,"passed":13,"fails":[]}

$ node tools/audit.mjs
AUDIT {"version":"27.3.5","manifest":{"version":"27.3.5","permissions":["tabs","activeTab","storage","downloads","history","bookmarks","cookies","clipboardWrite","clipboardRead","menus","dns","webRequest","webRequestBlocking","<all_urls>"],"persistent":true},"npm":{"prod":"ok","total":0,"high":0},"fails":[]}

$ node tools/repro.mjs（标准包两次打包一致）
REPRO {"xpi":"f3a9cccde072b5d8a892e2aa617fcc09883002ca921e7233f6b6cc88bc5d68aa","runtime":"c769a75a2115489946a34a31ec08fc4cfdd17e4622afdbe97e564adcf25ec224","source":"（见最终打包输出 SHA256SUMS-27.3.5；源码包含本文件，哈希不写回包内）"}
```

- `node qa/check.mjs --json`（本版最终源码运行，非 strict）：web-ext 0 错 7 警、SonarQube 100 处存量、安全规则 6 错 44 警、tsc 121 条（真缺陷 4）、jscpd 0.16%（4 处 27 行）、madge 0 环、ruff 64 条存量、服务清单 17 项 0 问题；`failures` 仍为 `["SonarQube: 100 处","安全规则: 6 错误","tsc 真缺陷: 4 条","ruff: 64 条"]`。新增 `click-tabs.js`/`tabs.js` 在 sonar、安全规则、tsc 明细中均为 0 条，未引入新告警；存量告警未用放宽规则或吞错伪装通过，`--strict` 如实退出非零。
- 打包产物：标准 `miyu-sidebar-27.3.5.xpi`、`miyu-runtime-27.3.5.tar.gz`、`miyu-27.3.5-src.tar.gz`、特权 `xeno-privileged-27.3.5.xpi`，以及安装/升级脚本（标准版与特权版）；最终 SHA-256 以同目录 `SHA256SUMS-27.3.5` 与打包输出为准。

## 未验证边界

- 没有真机 Firefox 里加载 27.3.5 XPI 后点 B 站“立即观看”的端到端录屏；已用真实网页 HTML 证据、两个真实浏览器（Chromium/Firefox）的点击行为验证与 `qa/test-click-tabs.mjs` 的标签页 API 模拟测试覆盖根因链路。真机验收时重点确认：点击后侧栏回执出现 `【新标签页】…已切到这一页`，下一次 `browser_read` 读到 `https://www.bilibili.com/bangumi/play/ss21213` 页面正文而不是旧搜索页。
- 新标签页在慢设备上若加载超过 1.2s，回执仍会先返回并提示 read 新页；此时页面可能仍在加载，必要时再 wait/read 一次。页面加载等待没有改变 `browser_click` 的既有超时和观测窗口。
