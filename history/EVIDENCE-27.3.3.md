# 证据 · Xeno 27.3.3

- 审查问题（GitHub Copilot / opencodereview）：`browser_fetch` 重定向绕过公共主机检查，文件指向 `src/lib/tools/definitions.js:28-36` 与 `src/services/net.fetch/impl/net.js:110-116`，置信度 9/10。
- 修复前：`definitions.js` 只在工具调用前检查初始 URL，`fetchText` 使用 `redirect: "follow"`，公网 URL 302 到 `http://127.0.0.1:...` / `http://169.254.169.254/...` 会落到私网；`qa/gate-check.mjs` 只测了直接私网 URL。
- 修复后回归：

```
$ node qa/test-net.mjs
...
net.fetch 重定向防护全过
```

- 另有真实 Firefox 162 临时扩展验证：`net.worker` 的 fetch 会触发 `webRequest.onBeforeRequest`（`type: xmlhttprequest`、`originUrl` 与 `documentUrl` 均为 worker 地址、`tabId: -1`）；blocking listener 对 302 到 `http://127.0.0.1:PORT/secret` 返回 `{cancel:true}` 后，本地服务器没有收到 `/secret` 请求，worker fetch 抛出 `TypeError: NetworkError...`；`redirect: "manual"` 在 Worker 只返回 `opaqueredirect`（无 Location 头），所以必须在 webRequest 层拦截。
- 全量验证：`qa/test-*.mjs` 逐项通过、`qa/gate-check.mjs` 通过、`tools/gates.mjs` 39 组全过、`tools/build.mjs` 与 `--privileged` 构建成功。