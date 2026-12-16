# Xeno 27.3.3

这一版修 GitHub Copilot / opencode review 报出的高危问题：`browser_fetch` 只在入口检查初始 URL，公网地址 302 到本机、内网或云元数据地址时仍会被 `fetch` 自动跟随，绕过公共主机检查。

## 1. 公网判定收口到共享函数

`src/lib/net.js` 新增 `isPrivateHost`：只允许 http/https，规范化主机名（去 IPv6 方括号、去尾随点、转小写），拦截 `localhost` / `*.localhost`、IPv4 私网/环回/链路本地/CGNAT/0.0.0.0 段、IPv6 环回/链路本地/ULA 与 IPv4-mapped 地址；URL 解析失败按内网 fail-closed。原先散落在 `definitions.js` 里的正则删除，工具风险校验与网络层共用同一份规则。

## 2. 入口、最终地址与重定向三层拦截

- `net.fetch` 的 `fetchText` 在真正发请求前再查初始 URL；拿到响应后检查 `res.url`，缺失或落到私网时先取消 body 再抛 `E_TOOL_BLOCKED`，不把正文交出去。`search` 的最终 `res.url` 同样检查。
- 新增 `src/entries/background/redirect-guard.js`：用 `webRequest.onBeforeRequest`（`blocking`）只拦截 `net.worker` 发起的 GET 落到本机/内网/元数据地址，在重定向请求真正发出前取消。`postJSON` 的本机 POST、后台自身请求和普通网页浏览不受影响。
- manifest 增加 `webRequest` / `webRequestBlocking` 权限，`SECURITY.md` 补上权限用途与重定向 SSRF 威胁说明。

## 验证

- `qa/test-net.mjs` 全部通过：覆盖初始 URL、私网 IPv4/IPv6/映射/数字写法、重定向到内网/元数据、最终地址缺失、搜索重定向以及浏览器层拦截器放行/取消规则。
- 全部 `qa/test-*.mjs`、`qa/gate-check.mjs` 通过；`tools/gates.mjs` 39 组构建期检查全过；`tools/build.mjs` 与 `tools/build.mjs --privileged` 构建成功。