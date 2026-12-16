# Xeno 安全与权限审计

## 权限为什么是这些

| 权限 | 用途 | 风险处置 |
|---|---|---|
| `tabs` / `activeTab` | 侧栏要知道当前页面，页面动作要落到用户正在看的标签 | 只由后台执行，不暴露给页面脚本 |
| `<all_urls>` | 用户要求“读当前页/点当前页”时，页面脚本必须能注入任意站点 | 内容脚本 `all_frames:false`；不读表单值；动作走显式工具；`file:` 页面默认拒绝 |
| `storage` | 模型池、钥匙、配置 | 钥匙只存本机扩展存储，不进日志 |
| `downloads` | `browser_data` 导出/下载 | 只写用户明确指定的文件；下载/打开系统文件前确认 |
| `history` / `bookmarks` | 查询用户自己的历史/书签 | 只读查询也要确认（历史行踪会进模型上下文）；不批量上传 |
| `cookies` | 用户显式查询当前站点 cookie | 工具参数校验；读写/清空确认；不自动外发 |
| `clipboardWrite` | 复制正文/结果 | 只在用户点击复制或模型显式 write 时写 |
| `clipboardRead` | 粘贴功能读取系统剪贴板（`clip.js` 的 `navigator.clipboard.readText()`） | 工具前置确认（auto 任务也不跳过）；只返回前 4000 字；1200ms 超时转 `E_TOOL_FAIL`，不无限挂起；Firefox 115+ 声明该权限，实际读取仍依赖浏览器手势/权限弹窗，真机行为需按 Firefox 版本复核 |
| `menus` | 页面右键菜单“读这一页/复制正文/复制链接” | 菜单动作只走 `tool.executor` 的只读/写剪贴板工具，不直接碰 cookie/存储/历史 |
| `dns` | `redirect-guard` 在放行域名请求前解析 DNS，拦截解析到私网的地址 | 只读解析；解析失败/空结果 fail-closed；字面量私网地址在解析前已拦截 |
| `webRequest` / `webRequestBlocking` | 在 `net.worker` 的 GET 请求真正发出前取消本机/内网/元数据目标 | 监听器只匹配 worker origin 的 GET；POST 本机 OCR、后台请求和普通网页浏览不受影响；域名先查 DNS 结果再放行 |

## 威胁模型

1. **恶意网页**：页面脚本只在 `page.bundle.js` 里，工具动作有白名单；动态执行通道（`browser_eval` / `eval`）已移除；密码、cookie、历史、下载、剪贴板等敏感能力有确认闸门。
2. **恶意模型输出**：工具调用必须过 `tool.executor` 的参数校验、风险闸门和步预算；写动作串行，不能靠并行绕过顺序。
3. **本机中转**：只监听 `127.0.0.1`，每次启动生成 token；`/call` / `/reply` 都要 token；消息上限 256KB。
4. **供应链**：生产依赖为空；开发依赖走 `npm audit --omit=dev`；发布包带 SHA256SUMS，安装器逐包校验。
5. **密钥**：不写进源码、日志、trace snippet；`trace()` 只保留 20 条、120 字符摘要。
6. **重定向/DNS SSRF**：`browser_fetch` 的初始 URL、worker 请求入口、最终 `res.url` 都走共享的 `isPrivateHost`（IPv4/IPv6/映射地址/localhost/非 http 一律按内网拒绝）；浏览器 `webRequest` 在 worker 的 GET 发出前拦截字面量私网目标，并通过 `dns.resolve` 检查域名解析结果，解析到私网、空结果或解析失败一律取消；`redirect:"follow"` 仍可保留公网→公网跳转。
7. **本地文件隔离**：`file:` 不属于 `browser_tab` / `browser_act` / `browser_storage` 的 URL 白名单；`open` / `tab new` / `new_tab` / `new_window` 在创建前再拦一次 `isFileUrl`；`askPage` 与识屏准备层拒绝读取/截图 `file:` 页面，避免本机文件正文或截图进入模型上下文。即使 Firefox 用户手动开启“允许扩展访问文件 URL”，模型驱动链路也默认拒绝。

## 发布前必须跑

```bash
npm test
node tools/build.mjs
node tools/gates.mjs
node tools/contracts.mjs
node tools/audit.mjs
node tools/repro.mjs
node qa/check.mjs          # 需要外部 QA 工具链（见 qa/README.md）
```

`AUDIT` 输出必须 `fails: []`；`REPRO` 两次 xpi/runtime 哈希必须一致。`qa/check.mjs --strict` 与 Ruff 还包含当前已知的存量 ESLint/Sonar 复杂度、安全规则和 Python lint 告警，发布时以命令实际输出为准，不得用跳过或吞错的方式伪装通过。`persistent: true` 的后台页是当前已知的资源风险，改成事件页会改变侧栏/中转生命周期，留到单独版本评估。
