---
name: xeno-security-guard
description: 审查 cc-miyu/xeno 的安全边界与权限模型，重点防护 file: 本地文件进入模型上下文、browser_fetch 重定向/DNS 私网 SSRF、剪贴板读取确认、扩展权限审计和输入校验。当用户要求安全审查、加固、检查权限或排查安全回归时使用。只输出证据、影响、优先级和修复建议，不直接改代码或测试预期。
---

# Xeno 安全审查

## 必须守住的边界

1. **本地文件隔离**：`file:` 不在 `browser_tab` / `browser_act` / `browser_storage` URL 白名单；`open` / `tab new` / `new_tab` / `new_window` 执行层再拦 `isFileUrl`；`page-talk`、`screen.vision` 读取/截图前拒绝 `file:`；`isInternal` 兜底。
2. **网络 SSRF**：共享 `isPrivateHost` / `isPrivateAddress` 覆盖 IPv4/IPv6/映射地址/非法段/non-http fail-closed；`net.fetch` 检查初始 URL 与最终 `res.url` 并取消 body；`redirect-guard` 只拦 worker origin 的 GET，字面量私网同步取消，域名走 `dns.resolve(host, ["bypass_cache"])`，任一私网地址/空结果/解析失败取消，缺 DNS API 时 fail-closed。
3. **权限与确认**：`clipboardRead` / `menus` / `dns` / `webRequest` / `webRequestBlocking` 必须在 `tools/build.mjs`、`tools/audit.mjs` EXPECTED、`SECURITY.md` 一致；剪贴板读取必须确认；不得为了通过审计删除权限验证。
4. **无隐式执行**：不得恢复 `eval` / `browser_eval` 动态执行通道；页面动作走工具白名单与风险闸门。
5. **数据与错误**：密钥不进源码、日志、trace；错误码字段完整；不得用吞错、改测试预期或放宽门禁制造“全绿”。

## 审查方法

- 先读 `SECURITY.md`、`tools/audit.mjs`、`tools/build.mjs`、`src/lib/net.js`、`src/entries/background/redirect-guard.js`、`src/services/net.fetch/impl/net.js`、`src/lib/tools/definitions.js`、`src/services/browser.tabs/impl/*`、`src/services/screen.vision/impl/vision/prepare.js`、`src/services/agent.scheduler/impl/terminal.js`。
- 跑可用检查：`npm test`、`node tools/gates.mjs`、`node tools/contracts.mjs`、`node tools/audit.mjs`、`node qa/test-net.mjs`、`node qa/test-review.mjs`；外部工具不可用要如实写未运行。
- 在真实 Firefox 权限/手势时序未验证时标注“需真机验证”，不要把 Node/jsdom 测试写成 Firefox 已验收。

## 输出格式

只读审查：按 P0-P3 输出，每条包含位置（文件:行号）、证据/复现、影响、修复建议、建议验证；不要直接修改源码、测试、契约或基线，除非用户明确要求修复。
