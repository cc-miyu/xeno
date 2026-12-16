# Miyu 27.3.4

这一版处理第二轮外部代码审查报告里可修复的全部问题（U1 / F1 / F2 / V1 / V2 / V3 / V4 / V5），同时保留 27.3.3 的重定向防护。

## 1. 本地文件隔离（U1）

- `browser_tab` / `browser_act` 的页面导航白名单与 `browser_storage` 的 cookie URL 白名单移除 `file:`；保留 `http(s)`、`about:`、`data:`（`data:` 只用于隔离页渲染，不用于 cookie）。
- `tabs` 命令的 `open` / `tab new` 与 `tabs` 控制层的 `new_tab` / `new_window` 在 `tabs.create` / `windows.create` 之前再次执行 `isFileUrl` 拦截，直接调用服务也返回 `E_TOOL_BLOCKED`。
- `page-talk` 的页面调用与 `screen.vision` 的识屏准备层在读取/截图前拒绝 `file:` 页面；`isInternal()` 同时把 `file:` 归为不可注入页，避免本机文件正文或截图进入模型上下文。

## 2. 网络 SSRF 补漏（F1）

- 新增共享 `isPrivateAddress` / `isIpLiteral`，覆盖 IPv4 非法段、IPv6 环回/链路本地/ULA 与 IPv4-mapped。
- `redirect-guard` 在字面量私网拦截之后，对域名调用 `browser.dns.resolve(host, ["bypass_cache"])`：任一解析地址属于私网、结果为空或解析失败一律返回 `{cancel:true}`；字面量公网 IP 不发 DNS 查询；生产入口在缺少 `dns` API 时使用 fail-closed 解析器。
- manifest、`tools/audit.mjs` 与 `SECURITY.md` 同步新增 `dns` 权限。

## 3. 网关回退后的模型身份（F2）

- `agent.scheduler` 的终态结果优先保留网关 `result.model`（真实接管线路的模型 ID）；只有缺失时才回退到 `lane.ref`，避免下游 `talk-turn` 继承失败的原模型。

## 4. QA / 测试 / 契约 / 发布入口（V1、V3、V4）

- `package.json` 新增 `npm test`（同时保留 `test:fast` 别名），由 `tools/test.mjs` 依次真实运行 `qa/test-*.mjs`（13 个）与 `qa/gate-check.mjs`（1 个）。
- `tools/archive.py source()` 纳入 `qa/` 与 `.gate-baseline.json`，并在打包时跳过 `node_modules` 与符号链接；源码包不再缺 QA 文件或行数基线。
- `contracts/quality.json` 重写为 13 条当前真实存在的源码/测试契约；`tools/contracts.mjs` 不再只 grep 测试名，而是真实执行每个测试脚本并校验源码标记。
- `tools/release-check.mjs` 增加 QA 回归步骤，Ruff 改为“未安装才跳过，已安装失败就失败”，并修正过时的汇总文案。
- README、QUALITY、QA、SECURITY、MICROKERNEL、BENCHMARKS 同步当前命令、测试口径、权限与包体预算；删除旧的 `<30KB`、`525 项 JS`、`47 项 Python`、`9 步发布总检`等过期描述。

## 5. 权限审计与文档一致（V2、V5）

- 保留 `clipboardRead` 与 `menus` 并纳入 `tools/audit.mjs` 的 EXPECTED、`SECURITY.md` 权限表与用途/风险说明；新增 `qa/test-review.mjs` 验证剪贴板读取确认、原文/前缀返回与读写路径。
- `tools/release-check.mjs` 与 `tools/audit.mjs` 均不再吞错或把已声明权限误报为未审计。
- README 页面包预算改为实际口径：软线 48KB / 硬线 96KB（27.3.3/27.3.4 实测约 48.3KB）。

## 验证入口

```bash
npm test
node tools/build.mjs
node tools/gates.mjs
node tools/contracts.mjs
node tools/audit.mjs
node qa/check.mjs
node tools/repro.mjs
```

实际结果与哈希见 `EVIDENCE-27.3.4.md`。`qa/check.mjs --strict` 仍包含已知的存量 ESLint/Sonar 复杂度与安全规则告警，不在本版范围；没有真机 Firefox 证据的项目（`file:` 权限边界、`dns.resolve`、`clipboardRead` 手势时序）在文档中继续标为未验证。
