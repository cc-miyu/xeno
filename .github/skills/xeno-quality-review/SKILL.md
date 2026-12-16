---
name: xeno-quality-review
description: 用顶级开源工具组合对 cc-miyu/xeno 做代码审查、质量审计或发布前检查；覆盖 web-ext lint、ESLint+sonarjs/no-unsanitized、tsc checkJs、jscpd、madge、ruff、vulture。当用户要求审查、查问题、质量把关或验证 27.3.5 修复时使用。只输出证据、影响、优先级和修复建议，不直接改代码、不修改测试或门禁预期。
---

# Xeno 开源工具组合审查

## 先读仓库事实

开始前读取：

- `.github/copilot-instructions.md`、`README.md`、`QUALITY.md`、`SECURITY.md`
- `qa/README.md`、`qa/eslint.config.mjs`、`qa/check.mjs`
- `tools/gates.mjs`、`tools/contracts.mjs`、`tools/audit.mjs`、`tools/release-check.mjs`

以当前检出提交为准，不凭旧版本印象下结论。

## 工具组合

| 工具 | 查什么 | 仓库入口 |
|---|---|---|
| `web-ext lint` | Firefox manifest / API / CSP / 不安全赋值 | `node qa/check.mjs` |
| `eslint + sonarjs` | 认知复杂度、重复分支、嵌套赋值 | `node qa/check.mjs --json` |
| `eslint + no-unsanitized` | `innerHTML` / 动态执行等注入模式 | 同上 |
| `tsc --checkJs` | 类型、空值、未声明全局 | 同上 |
| `jscpd` | 重复代码克隆 | 同上 |
| `madge` | 循环依赖 | 同上 |
| `ruff` | Python 静态检查 | `ruff check python/`（有则跑） |
| `vulture` | Python 死代码 | `vulture python/`（有则跑） |
| 仓库门禁 | 契约、权限审计、可复现构建 | 下面命令 |

## 必跑检查（当前环境可执行时）

```bash
npm test
node tools/build.mjs
node tools/gates.mjs
node tools/contracts.mjs
node tools/audit.mjs
node tools/repro.mjs
node qa/check.mjs --json
```

若 `ruff` / `vulture` 已安装就运行，未安装要在报告里明确“未运行”，不能把未运行写成通过；已安装但失败不得吞掉。`qa/check.mjs --strict` 和 Ruff 目前包含已知存量 lint 告警，报告要区分“本次改动引入”和“存量”。

## 27.3.5 重点核查面

1. `file:` 本地文件隔离：`browser_tab` / `browser_act` / `browser_storage` 白名单、`open` / `tab new` / `new_tab` / `new_window` 执行层、`page-talk`、`screen.vision`、`isInternal`。
2. 网络 SSRF：`src/lib/net.js` 的 `isPrivateHost` / `isPrivateAddress`；`net.fetch` 初始 URL、最终 `res.url`；`redirect-guard` 的 worker GET、origin 匹配、字面量私网、DNS 解析结果、私网 mixed、空结果/失败 fail-closed、`dns` 权限。
3. 网关回退：`terminal.js` 终态是否保留 `result.model`，缺失才回退 `lane.ref`。
4. QA/发布链路：`qa/`、`.gate-baseline.json`、`contracts/quality.json` 的 source/test 路径与源码包归档；`release-check.mjs` 的 Ruff 分支、测试步骤、失败透传。
5. 权限审计一致性：`tools/build.mjs` manifest 权限与 `tools/audit.mjs` EXPECTED、`SECURITY.md` 的 `clipboardRead` / `menus` / `dns` / `webRequestBlocking`。
6. 安全不变量：`clipboardRead` 读取必须确认；不得恢复 `eval`；不得通过改测试、放宽门禁、关闭 fail-closed 来让结果变绿。
7. QA strict：`qa/check.mjs --strict` 缺少 dist/QA 工具/ESLint/Sonar 配置或输出无法解析时必须计入 `fail`，脚本或解析器抛错也必须非零退出；`--json` 的 `failures` 与实际一致。
8. 网络守卫 fail-closed：`src/entries/background.js` 的 `createSpawner` 必须传 `allowWorker: Boolean(netGuard)`；guard 缺失时 `spawn()` 不能创建 `net.worker`。
9. 点击新标签页：`src/services/browser.tabs/impl/click-tabs.js` 仅对可能新开页的点击/回车/提交动作观测 tabs；单个新页切前台并等待加载后注入 `【新标签页】` 回执与 `meta.tabId/newTabs`；多个新页只列清单不自动切；只读动作零额外 tabs 查询；不得绕过 core clock 直接计时。

## 输出格式

只读审查，只输出：

- 按优先级 P0/P1/P2/P3 分组
- 每条：文件:行号、证据/复现/工具规则、影响、修复建议、验证命令
- 同类问题合并；没有证据的猜测标“待验证”，不要写成确定缺陷
- 明确列出已运行和未运行的工具

除非用户明确要求“直接修”，否则不要编辑任何源码、测试、契约、`SECURITY.md` 或 `.gate-baseline.json`。
