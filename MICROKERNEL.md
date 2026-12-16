# Miyu 27.3.14 架构合同

**A 是逻辑微内核，不是 seL4/QNX 那种带地址空间隔离的纯微内核。** Firefox MV2 后台只有一个常驻页，UI/DOM 必须留在页面；给 20 个服务各开 Worker 会在 Celeron G3900/4GB 上被启动和消息复制拖死。26.0.5 做的是：

> 用微内核的机制和权限模型治理运行时服务：内核只做注册、路由、能力、生命周期；服务只通过带能力校验的端口通信；不假装同一进程里有硬件隔离。

## 规模

- 17 个 JS 服务 + 3 个 Python 本机服务 = 20 个运行时服务。
- JS 服务：`store.config` `model.catalog` `transport.local` `transport.gateway` `tool.executor` `browser.tabs` `net.fetch` `screen.vision` `agent.scheduler` `agent.loop` `session.turn` `relay.client` `browser.page` `ui.gpu` `ui.stream` `ui.settings` `ui.shell`。
- Python 服务：`relay.host` `runtime.cli` `runtime.deploy`。
- 纯逻辑服务已删除：`contracts` `context.prompt` `intent.router` `tool.registry`；对应能力进 `src/lib/`。
- `kernel` 不再是服务，不再有 `service.json`，不再出现在任何 `requires` 或 `host.api("kernel")`。

## 对标原则

| 顶级实现 | 拿什么 | 不拿什么 |
|---|---|---|
| seL4 | 最小内核、capability 授权、调用必须显式被授予 | 形式化验证、页表/地址空间、硬件中断 |
| QNX | 消息传递、故障不互相污染、生命周期监督 | 每服务独立进程/调度器 |
| Fuchsia Component Framework | 组件清单、能力路由、协议而不是全局服务定位 | 每组件独立环境 |
| L4 | 短 IPC、请求/回复关联、超时与取消 | 微秒级 IPC 性能承诺 |

## 内核四件机制

`src/core/` 是内核，不参与服务依赖图。

1. **Registry**：校验清单 `id / provides / requires / grants / services / isolation`，登记服务，做二遍图检查（依赖存在、grants 是 requires 子集、op 真实存在）。
2. **Router**：唯一调用入口。校验 caller、目标状态、op、参数封套；记录 p95/失败/连续失败；连续 3 次致命失败熔断。
3. **Capabilities**：每服务一张能力表，精确到 `target.op`；平台服务只允许 `browser / storage / seed / confirm`。
4. **Supervisor**：boot / drain / swap / plug / unplug / generation / dispose；换盒后旧 Promise 不污染新代。

内核不存业务状态，不 import 任何服务。`clock / log / bus / safe / errors / service / worker` 是内核 ABI 与机制，不是服务。

## 服务合同

```json
{
  "id": "agent.loop",
  "version": "26.0.5",
  "provides": ["talk", "warmPlan"],
  "requires": ["store.config", "tool.executor", "model.catalog"],
  "grants": {
    "store.config": ["get"],
    "tool.executor": ["run"],
    "model.catalog": ["route", "usable", "pick", "candidateSet", "perfOf", "markLatency"]
  },
  "services": []
}
```

约束：

- `grants` 的 key 必须是 `requires` 的子集；不允许“依赖了但没授权”。
- `grants` 的 op 必须存在于目标 `provides`；不允许幽灵能力。
- 服务里不能有 `ctx.api("x")`。只有 `ctx.port("x")`（只含已授权 op 的窄端口）、`ctx.call("x", "op", ...args)`（一次性调用，同样过能力门）、`ctx.services`（仅 manifest 声明的平台服务）。
- 服务之间禁止 import 对方 `index.js` / `impl/*`；静态门只允许自身、`core`、`lib`、entry/worker。
- 服务状态归自己；内核只存注册表、健康度、在途计数、代际。

## 隔离级别

A 是**异常级 + 生命周期级**隔离，不是地址空间级：

- 服务抛错由 Router 捕获、记账、熔断到该服务；调用方拿到归一错误。
- 单个服务创建失败只标 `down`，其余服务继续 boot；依赖方仍可建盒，但调用时收到 `E_SERVICE_DOWN`。清单/成环这类结构错误仍直接抛出。
- `swap/unplug` 先 drain；超时物理 abort；generation 递增，旧结果不进新代。
- 同一 realm 里的死循环/内存泄漏仍可能拖住整个 realm；这是 A 的已知边界，不写成“进程隔离”。

## B 侧 Worker

- `net.fetch` 是唯一的 Worker 隔离服务：`"isolation": "worker"`、`"worker": "net.worker.js"`。
- Worker 没有 DOM、storage、tabs；只接 `fetchText / search / postJSON`。
- 主 realm 的 `create()` 是死门，没有 Worker 时 `E_WORKER_DOWN`，不偷偷回主线程。
- Worker 崩溃：`onerror` 立即封死、终止、拒绝所有在途；下一次调用立即失败，不等 30 秒。
- Worker 服务不能热换盒；换实现要重建内核。
- 不为 UI/DOM 服务开 Worker；不做 20 个 Worker。

## Realm

- background 一个 `createKernel`，12 个 JS 服务。
- sidebar 一个 `createKernel`，4 个 JS 服务。
- content 是叶子 realm，只有一个页面代理 `browser.page`；不建 registry，保持页面包软线 48KB / 硬线 96KB（27.3.3 实测 48.3KB）。
- 跨 realm 只走 `runtime.connect` / `runtime.sendMessage`，不共享活对象。
- Python 3 个本机服务不进 JS 能力图，只走 relay/HTTP。

## 不能吹的边界

- A 不是纯微内核，只是微内核化；严格隔离走 B，代价是 Worker/消息复制，UI 不可迁移。
- 不承诺 seL4 级形式化验证；JS 没有地址空间，只有能力表和路由检查。
- 不承诺性能提升；消息化可能增加少量开销，必须有上一代基线 A/B 才能写数字。
- 不把 Node/jsdom 测试写成 Firefox 真机验收。
