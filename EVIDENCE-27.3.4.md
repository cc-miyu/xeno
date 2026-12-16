# 证据 · Xeno / Miyu 27.3.4

- 外部审查报告：用户上传的第二轮报告（U1 file 本地文件、F1 DNS/重定向、F2 回退模型 ID、V1 QA/契约/发布入口、V2 权限审计一致、V3 Ruff 吞错、V4 行数基线、V5 页面包预算）。
- 执行环境：Linux 云主机，仓库 `/home/user/work/miyu-sim`，基于 27.3.3 提交 `c5f2ad5`。

## 修复前到修复后

- U1：`URL_PAGE` / `URL_COOKIE` 原含 `file:`，`tabs.create` / `windows.create` 只信 schema，`askPage` 只判不含 `file:` 的 `isInternal`；修复后白名单移除 `file:`，`open` / `tab new` / `new_tab` / `new_window` 4 处执行层再拦，`page-talk` 与 `screen.vision` 准备层显式拒绝，`isInternal` 纳入 `file:` 兜底。
- F1：27.3.3 已覆盖初始 URL、最终 `res.url` 与字面量重定向取消；本版在 `redirect-guard` 增加 `browser.dns.resolve(host, ["bypass_cache"])` 结果校验，解析到私网/空结果/解析失败一律 cancel，缺 `dns` API 的生产守卫 fail-closed；manifest、audit 与 SECURITY 同步加入 `dns` 权限。
- F2：`terminal.js` 终态原写死 `model: lane ? lane.ref : ""`；修复后 `result.model || (lane ? lane.ref : "")`，网关回退后的真实模型 ID 不被覆盖。
- V1：原 `npm test` 缺失、源码包无 `qa/check.mjs`、`tests/` 不存在、`contracts/quality.json` 11/13 引用旧路径；修复后新增 `tools/test.mjs` 与 `npm test`，归档纳入 `qa/` 并排除 `node_modules`/符号链接，契约改为 13 条真实存在条目且 `tools/contracts.mjs` 真实执行测试脚本而非只 grep 测试名。
- V2：`clipboardRead` / `menus` 原在 manifest 但 audit 报错、SECURITY 写不申请；修复后纳入 EXPECTED 与 SECURITY 风险说明，`qa/test-review.mjs` 覆盖剪贴板读取确认、原始/前缀返回与读写路径。
- V3：`release-check.mjs` 原 `command -v ruff && ruff check ... || echo 跳过` 会吞错；修复为 `if command -v ruff; then ruff check python/; else echo ...; fi`，已装 Ruff 的失败会透传非零退出码。
- V4：`.gate-baseline.json` 纳入源码归档必需文件（缺失即报错）与 git；clean checkout 首次 gates 也检查行数净增。
- V5：README/QUALITY/MICROKERNEL/BENCHMARKS 的 `<30KB` 与旧预算全部同步为软线 48KB / 硬线 96KB；实测 `page.bundle.js 48.3KB`（超软线 0.3KB 只提示，硬线不破）。

## 实测输出

```text
$ npm test
QA 回归：14 / 14 个脚本通过（13 个 qa/test-*.mjs + qa/gate-check.mjs）
qa/test-review.mjs：11 项全过（file 白名单/执行层拦截/页面读取与识屏拦截/模型 ID/DNS 4 例/剪贴板/标签复用）

$ node tools/build.mjs
✓ 版本 27.3.4 · bg.bundle.js 229.9KB · page.bundle.js 48.3KB · app.bundle.js 102.6KB · net.worker.js 18.5KB
✓ 清单 dist/manifest.json（可移植，无特权层）

$ node tools/gates.mjs
全过：39 组构建期检查
· 源码净变化：+64 行（18493 → 18557）
· 页面包 48.3KB / 软线 48KB（超软线 0.3KB，不拦，硬线 96KB）

$ node tools/contracts.mjs
{"version":"27.3.4","total":13,"passed":13,"fails":[]}

$ node tools/audit.mjs
AUDIT {"version":"27.3.4","permissions":["tabs","activeTab","storage","downloads","history","bookmarks","cookies","clipboardWrite","clipboardRead","menus","dns","webRequest","webRequestBlocking","<all_urls>"],"persistent":true,"npm":{"prod":"ok","total":0,"high":0},"fails":[]}

$ node tools/repro.mjs
REPRO {"xpi":"ae7183d39499044c423e953d4056c0f005ede3a03a1faef43dfc90a0f35b8af5","runtime":"054740a190cd0fa51aa65adf5957642bd10008856cb65adcaf56a8516869495f","source":"ef0e014e8d573bf63ba4e7ed5786213a14e21b1691884e0ccc9779c8652f9fff"}
```

- `node qa/check.mjs --json`（非 strict）：web-ext 0 错 7 警、SonarQube 100 处存量（认知复杂度/循环分支等）、安全规则 6 错 44 警、tsc 121 条（真缺陷 4）、jscpd 0.16%、madge 0、ruff 64 条存量、服务清单 0 问题。`--strict` 因上述存量 lint 失败，本版未用放宽规则或吞错伪装通过；`ruff check python/` 在已安装 Ruff 的本机同样因存量 64 条返回非零，符合 V3 的“已安装失败不得跳过”要求。
- 源码包已实际检查包含 `qa/` 与 `.gate-baseline.json`，排除 `node_modules`/`dist`/`history`；`tools/archive.py` 对 `qa/check.mjs`、`qa/test-net.mjs`、`.gate-baseline.json` 缺失做硬失败，不再静默跳过。
- xpi/runtime 哈希为上面 `REPRO` 输出的可复现哈希；source 包哈希由 `tools/package.mjs` 最终输出（不写回包内避免自引用）。

## 未验证边界

- 真机 Firefox 的 `file:` URL 权限开关行为、`dns.resolve` 权限和 Promise 阻断监听器实际时序、`clipboardRead` 手势/权限弹窗仍未在真机重跑；已用单元回归覆盖守卫与工具层逻辑，基于 MDN 确认 `dns.resolve` 返回 `{addresses}`、`bypass_cache` 为有效 flag、Firefox 52+ 支持 blocking listener 返回 Promise。
- `qa/check.mjs --strict` 的存量 ESLint/Sonar 复杂度与安全规则告警、Ruff 64 条存量告警未清零，发布总检不会把这两项伪装通过。
