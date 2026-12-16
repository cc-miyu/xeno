# ADR 0009：并行接管的物理断连与 eval 安全边界

- 状态：已实施（10.0.0 底座，作为 11.0.0 的前置硬化）
- 日期：2026-11-26

## 背景

10.0.0 的并行候选只在“逻辑上”切替补：主模型卡死后，显示线换成替补，但旧请求是否真的释放、替补已经完成时谁来收尾、两段文字重叠多少才允许接，缺少硬约束。另一个边界是 `browser_eval`：它允许任意 JS，又没有可抢占的超时；页面一旦同步死循环，15 秒预算只是看门狗的数字，不是物理事实。

## 决定

### 1. 主模型静默卡死必须物理 abort

`race.js` 的 stall 看门狗发现主模型超过 `stallMs` 没出新字后：

1. 选文本最长的替补；
2. `become()` 对旧主模型执行 `turn.close()`，`AbortController` 触发，`fetch` / SSE reader 的 `signal` 收到 abort，底层 socket 被取消；
3. 若替补早已完成，提拔后立即 `done()` 收尾。

第 3 条是本次修掉的真实缺陷：旧代码只提拔不结算，替补已经写完也会把整轮 Promise 挂成僵尸。新测试用一条永不 resolve、只监听 abort 的假请求证明：替补被提拔时旧请求收到 abort，整轮正常返回。

### 2. 接管只许 90% 以上重叠

`splice()` 不再接受“8 个字符能接上就接”。重叠字符数必须同时满足：

- 至少 8 个字符；
- 占较短文本的 90% 以上。

低于 90% 直接 `reset`：清掉半截话，让替补从头写，UI 标注“网络波动，已自动切换”。这防止两个不同模型把一段 JSON、一句结论接成语法坏掉的缝合怪。

### 3. eval 是静态闸门，不是“容器”

浏览器里不存在“能碰 DOM 又能被杀掉”的沙箱：

- Web Worker 没有 DOM，`document.querySelector` 在 Worker 里不存在；
- 跨域 iframe 碰不到父页 DOM；
- `Worker.terminate()` 杀不掉 content script / 页面主世界里的同步 `while(true)`；
- 内容脚本运行在扩展隔离世界，页面 CSP 通常不拦它；真正被 CSP 拦的是往页面主世界注入的内联脚本。`new Function()` 不是 CSP 绕过，页面 CSP 该拦还是拦。

因此 `browser_eval` 的边界落在三处，而不是假装有容器：

1. 源码上限 4KB；
2. 静态拒绝 `while` / `do` / `for`，改用 `forEach` / `map` 或拆成多条命令，避免同步死循环卡死标签页；
3. 二次执行、存储、`document.cookie` 等敏感操作要求确认；
4. 页面一旦报 CSP / 安全策略错误，content script 记住该页已拒绝，后续 eval 直接快速失败，提示改用 `read / click / type`，不再无限重试；
5. 系统提示词写死同样的退路。

## 后果

- 静默超时不占连接池；替补完成时不会挂死。
- 低重叠接管会重置，不产生坏 JSON。
- eval 不是“任意代码容器”，复杂操作应走 12 个声明式命令；这是物理约束，不是实现偷懒。
- 未做：Python 端云 API 转发（当前云模型由 JS 直连，Python 中转只执行本机工具，不存在 Python 连接池被云请求占满的问题）；MV3 迁移（当前仍是 MV2 persistent background，没有 Service Worker 休眠）。

## 验证

- `node --test tests/js/*.spec.mjs`：48 项通过；
- `PYTHONPATH=python python3 -m unittest discover -s tests/py`：24 项通过；
- `node tools/gates.mjs`：9 组全过。
