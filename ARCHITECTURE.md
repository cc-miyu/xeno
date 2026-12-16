# Miyu 27.3.14 架构

## 约束

- Firefox MV2 后台只有一个常驻页；UI/DOM 必须留在各自页面。
- 目标最低机是 Celeron G3900 / 4GB / HD610 / SATA，不拿云主机当基线。
- 不为架构名词增加进程。Worker 只给无 DOM、无依赖、可结构化克隆的纯计算/网络服务。

## 内核只有四件机制

`src/core/` 是内核，不是服务，不进入服务依赖图。

### Registry

`createKernel({ services })` 在启动前校验每份清单：

- `id / provides / requires / grants / services / isolation`
- `requires` 必须存在；不能依赖自己
- `grants` 的 key 必须是 `requires` 的子集
- 每个授权 op 必须真实存在于目标 `provides`
- `isolation: "worker"` 的服务不能有同 realm 依赖

`checkGraph` 在全部清单到齐后做二遍图检查，避免幽灵服务/幽灵 op。

### Router

`invoke(id, op, args, meta, caller)` 是唯一调用入口：

- 校验 caller 与 `grants`
- 校验目标状态（ready / draining / down）
- 校验 op 在 `provides` 内
- 参数封套最大 64KB
- 记录调用数、失败数、连续失败、p95 延迟
- 连续 3 次致命失败打开熔断，状态置 `down`
- Promise 落地前检查 generation；旧代结果不污染新代统计

服务之间不能直接 import 对方实现。静态门发现跨服务 import 直接失败。

从发送到本机老链路的 9 层图与每层责任，见 `docs/CALL-MAP.md`。层数不是问题，语义混层才是。

### Capabilities

每个服务一张能力表，授权精确到 `target.op`：

```json
"requires": ["store.config", "model.catalog"],
"grants": {
  "store.config": ["get"],
  "model.catalog": ["route", "usable", "pick"]
}
```

平台服务单独白名单：`browser / storage / seed / confirm`，服务只能在 `services` 里申请，不能自己去找全局对象。

`ctx.port(target)` 返回**只含已授权 op 的窄端口**；端口 getter 在调用时读当前实现，所以目标后建、换盒、重插都不会让旧端口绕过能力门。`ctx.call` 是同一路由的一次性入口。

### Supervisor

- `boot()`：逐服务建盒。单个服务创建失败只把它标 `down`，其余服务继续启动；依赖方仍可建盒，但调用时收到 `E_SERVICE_DOWN`。清单/成环这类结构错误仍会直接抛出，不能让 CI 静默。
- `swap()`：先 drain，超时物理 abort；generation 递增；snapshot/restore 交给新实现；Worker 服务不允许热换。
- `plug()/unplug()`：运行时插拔；有依赖方时拒绝拔出。
- `dispose()`：逆序销毁，清空端口与门面。

## 服务边界

- 服务只导出 `create(ctx)` 和 `manifest`；内部实现放 `impl/`。
- 服务之间禁止直接 import；只能 `ctx.port` / `ctx.call`。
- 纯逻辑不建服务。`schema / text / url / coalesce / motion / live / commands / prompt / tools / intent` 全部在 `src/lib/`。
- 服务状态归自己；内核只存注册表、健康度、在途计数和代际，不存业务状态。

## 20 个运行时服务

| 层 | 服务 | 责任 |
|---|---|---|
| background | `store.config` | 配置读写、迁移、可保存性 |
| background | `model.catalog` | 模型池、路由候选、健康度、延迟账本 |
| background | `transport.local` | 本机 OpenCode 老协议调用、目录/模型读取、SSE 解析 |
| background | `transport.gateway` | 远端/本机统一调用、首字预算、降级 |
| background | `tool.executor` | 工具 schema、effect 闸门、确认、执行 |
| background | `browser.tabs` | 标签页、页面脚本注入、跨标签动作 |
| background | `net.fetch` | **Worker 隔离**：取网页、搜索、本机 POST |
| background | `screen.vision` | 识屏、截图、WebGL 核显预处理 |
| background | `agent.scheduler` | 候选赛跑、对冲、取消 |
| background | `agent.loop` | 主循环、工具调用、历史压缩 |
| background | `session.turn` | 一轮会话的所有权与停止 |
| background | `relay.client` | 本机 relay 的 SSE 命令通道 |
| sidebar | `ui.gpu` | 核显动效与降级 |
| sidebar | `ui.stream` | 流式落屏、合流 |
| sidebar | `ui.settings` | 设置面板 |
| sidebar | `ui.shell` | 侧栏外壳、动作卡、无障碍 |
| content | `browser.page` | 页面代理：读、点、填、等、查询 |
| local | `relay.host` | 本机 relay HTTP/SSE |
| local | `runtime.cli` | 本机 CLI |
| local | `runtime.deploy` | 本机部署 |

前 17 个是 JS 服务；后 3 个是 Python 服务。Python 不进 JS 能力图，只通过本机 relay/HTTP 与扩展通信。

## B 侧：Worker 隔离试点

`net.fetch` 的清单：

```json
"isolation": "worker",
"worker": "net.worker.js"
```

- `src/core/worker.js` 用 `Worker` + 消息 id + 超时 + 错误序列化 + AbortSignal 转发建立远程服务。
- `src/workers/net.worker.js` 只允许 `fetchText / search / postJSON` 三个 op，别的 op 在 Worker 内也拒绝。
- 主 realm 的 `net.fetch` 服务 `create()` 是死门；没有 Worker 时返回 `E_WORKER_DOWN`，绝不静默回主线程。
- Worker 崩溃：`onerror` 立刻封死、终止、拒绝所有在途；下一次调用立即失败，不等到 30 秒超时。
- Worker 服务的 `swap` 被内核拒绝；换实现要重建内核。

这是一根隔离线，不是 20 个 Worker。UI、DOM、有状态服务继续留在各自 realm。

## 跨 realm

- background / sidebar 各自建一个 `createKernel`。
- content 是叶子 realm：只有一个页面代理，不建 registry，避免把内核代码塞进每个标签页。
- 跨 realm 只走 `runtime.connect` / `runtime.sendMessage`，不共享活对象。

## 生命周期与故障

- **服务创建失败**：标 `down`，不拖死 boot；依赖方拿到会拒绝的端口。
- **调用失败**：Router 记账；连续致命失败熔断；良性错误不垫高 streak。
- **换盒**：drain → generation++ → snapshot → dispose → 新实现 → restore；旧 Promise 落地不记到新盒。
- **Worker 崩溃**：只断这一根线；下一次调用立即 `E_WORKER_DOWN`。
- **同 realm 死循环/内存泄漏**：A 的已知边界，不能写成进程隔离。

## 与顶级微内核的对应

| 参考 | 采用 | 不采用 |
|---|---|---|
| seL4 | 最小内核、capability、调用必须显式授权 | 形式化验证、页表/地址空间、硬件中断 |
| QNX | 消息化调用、故障遏制、生命周期监督 | 每服务独立进程/调度器 |
| Fuchsia | 组件清单、能力路由、协议而非全局定位 | 每组件独立环境 |
| L4 | 短 IPC、请求/回复、超时与取消 | 微秒级 IPC 性能承诺 |

## 非目标

- 不把 A 说成“纯微内核”。
- 不在 4GB Celeron 上开 20 个 Worker。
- 不为兼容旧 `ctx.api` 保留双轨。
- 不承诺没有 A/B 的性能提升数字。
- 不把 jsdom/Node 测试写成 Firefox 真机验收。
