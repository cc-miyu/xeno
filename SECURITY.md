# Miyu 安全与权限审计

## 权限为什么是这些

| 权限 | 用途 | 风险处置 |
|---|---|---|
| `tabs` / `activeTab` | 侧栏要知道当前页面，页面动作要落到用户正在看的标签 | 只由后台执行，不暴露给页面脚本 |
| `<all_urls>` | 用户要求“读当前页/点当前页”时，页面脚本必须能注入任意站点 | 内容脚本 `all_frames:false`；不读表单值；动作走显式工具 |
| `storage` | 模型池、钥匙、配置 | 钥匙只存本机扩展存储，不进日志 |
| `downloads` | `browser_data` 导出/下载 | 只写用户明确指定的文件 |
| `history` / `bookmarks` | 查询用户自己的历史/书签 | 只读；不批量上传 |
| `cookies` | 用户显式查询当前站点 cookie | 工具参数校验；不自动外发 |
| `clipboardWrite` | 复制正文/结果 | 只在用户点击复制时写 |
| `webRequest` / `webRequestBlocking` | 在 `net.worker` 的 GET 重定向真正发出前取消本机/内网/元数据请求 | 监听器只匹配 worker origin 的 GET；POST 本机 OCR、后台请求和普通网页浏览不受影响 |

`clipboardRead` 不申请：Firefox 各版本行为不一致，且读取剪贴板属于高敏感能力，宁可少一个功能。

## 威胁模型

1. **恶意网页**：页面脚本只在 `content.js` 里，工具动作有白名单；`eval` 限制 4KB、禁 `while/do/for`、CSP 失败后记忆并拒绝重试。
2. **恶意模型输出**：工具调用必须过 `tool.executor` 的参数校验、风险闸门和步预算；写动作串行，不能靠并行绕过顺序。
3. **本机中转**：只监听 `127.0.0.1`，每次启动生成 token；`/call` / `/reply` 都要 token；消息上限 256KB。
4. **供应链**：生产依赖为空；开发依赖走 `npm audit --omit=dev`；发布包带 SHA256SUMS，安装器逐包校验。
5. **密钥**：不写进源码、日志、trace snippet；`trace()` 只保留 20 条、120 字符摘要。
6. **重定向 SSRF**：`browser_fetch` 的初始 URL、worker 请求入口、最终 `res.url` 都走共享的 `isPrivateHost`（IPv4/IPv6/映射地址/localhost/非 http 一律按内网拒绝）；浏览器 `webRequest` 在重定向 GET 发出前再次拦截，避免 302 把公网 URL 带到本机中继或云元数据地址。

## 发布前必须跑

```bash
node tools/build.mjs
node tools/gates.mjs
node --test tests/js/*.spec.mjs
python3 -m unittest discover -s tests/py -q
node tools/audit.mjs
node tools/repro.mjs
```

`AUDIT` 输出必须 `fails: []`；`REPRO` 两次 xpi/runtime 哈希必须一致。`persistent: true` 的后台页是当前已知的资源风险，改成事件页会改变侧栏/中转生命周期，留到单独版本评估。
