# Miyu 27.3.1

Firefox 侧栏 + 页面动作 + 本机 OpenCode。**逻辑微内核 + 20 个运行时服务**，能力调用只走窄端口，网络服务 `net.fetch` 是唯一的 Worker 隔离试点。

## 这版是什么

27.0.8 修完外部审计报的 24 条问题，按结构分 6 个改造：流结束语义统一（删 `finishRequired` 开关）、wait 等待语义重写（忙循环 6721 → 2）、动作层可操作性（`isActionable`）、掩码与 blob 安全（封死扩展同源 blob）、会话与命令层、上下文成本与构建。不是逐条打补丁，`RELEASE-27.0.8.md` 里写了每条的根因。

- `src/core/` 只留微内核机制：注册、路由、能力、生命周期。它不是服务，不参与服务依赖图。
- `src/lib/` 收无状态纯逻辑：schema、文本、命令解析、意图策略、工具表、动效、URL。服务可以直接 import，不再为纯函数建服务。
- `src/services/` 只保留有生命周期、有状态、有外部副作用的运行时服务。
- **17 个 JS 服务 + 3 个 Python 本机服务 = 20 个运行时服务。** 纯逻辑服务 `contracts`、`context.prompt`、`intent.router`、`tool.registry` 已删除，不再是“服务”。

`kernel` 服务已从服务图中移除。宿主只通过 `createKernel` 启动；服务只能拿到：

```js
ctx.port("store.config").get()        // 只含 grants 里的 op
ctx.call("model.catalog", "pick")     // 一次性调用，同样过能力门
ctx.services.browser                 // 仅有 manifest.services 声明的平台服务
```

没有 `ctx.api` 双轨兼容层。没有 grant 的 `target.op` 在路由层直接 `E_CAP_DENIED`；grants 里写幽灵 op 在清单检查时 `E_GRANT_BAD`。

## 运行时拓扑

| Realm | 服务 | 说明 |
|---|---|---|
| background | `store.config` `model.catalog` `transport.local` `transport.gateway` `tool.executor` `browser.tabs` `net.fetch` `screen.vision` `agent.scheduler` `agent.loop` `session.turn` `relay.client` | 一个 `createKernel`；`net.fetch` 在独立 Worker |
| sidebar | `ui.gpu` `ui.stream` `ui.settings` `ui.shell` | 一个 `createKernel`；只碰 DOM 与展示 |
| content | `browser.page` | 叶子 realm，注入一个页面代理；不建 registry，保持页面包 < 30KB |
| local runtime | `relay.host` `runtime.cli` `runtime.deploy` | Python asyncio/CLI/部署，走本机 relay，不进 JS 能力图 |

`net.fetch` 是 B 侧试点：`src/workers/net.worker.js` 在独立 Worker 里跑 `fetchText / search / postJSON`；主 realm 的 `create()` 是明确的死门，没有 Worker 时返回 `E_WORKER_DOWN`，**不会偷偷退回主线程 fetch**。

## 快速开始

```bash
npm ci
npm test                 # JS 全量（525 项）
npm run test:fast        # 核心快速回归
node tools/gates.mjs     # 静态门 + 构建 + 可复现打包
MIYU_RUNTIME_URL=... MIYU_XPI_URL=... npm run release:check  # 9 步发布总检：构建/测试/门禁/契约/变异/覆盖率/Python/审计/打包
python3 -m unittest discover -s tests/py -q
```

构建与打包：

```bash
node tools/build.mjs
node tools/package.mjs
```

产物在项目根：

- `miyu-sidebar-27.0.8.xpi`
- `miyu-runtime-27.0.8.tar.gz`
- `miyu-27.0.8-src.tar.gz`
- `install-27.0.8.fish` / `install-27.0.8.py`
- `upgrade-27.0.8.fish` / `upgrade-27.0.8.py`
- `SHA256SUMS-27.0.8`

安装器与包哈希以 `SHA256SUMS-27.0.8` 为准；不要拿旧版本文件改名。

## 目录

```text
src/core/       微内核：errors clock log bus safe service kernel capabilities worker
src/lib/        无状态纯逻辑与命令/意图/工具表
src/services/    17 个 JS 服务
src/workers/    B 侧隔离 Worker
src/entries/    background / content / panel 三个组合根
contracts/      JSON 契约与样例
python/         3 个本机服务 + 安装/升级模板
tests/js/       微内核、服务、UI、工具、回归
tools/          构建、门禁、变异、打包、归档
```

## 已验证与未验证

当前工作区实际跑过的结果写在 `QUALITY.md` 与 `EVIDENCE-27.0.8.md`。安装器不再从本机 OpenCode 配置读取密码，首次需要在侧栏「钥匙」里手填一次。没有真机 Firefox 的环境里，不会把 jsdom/Node 测试写成“Firefox 已验收”；Worker 的扩展权限、CORS、HD610 帧率、旧 OpenCode 兼容矩阵需要真机复核。

## 设计边界

这是 **A 逻辑微内核**，不是 seL4/QNX 的地址空间微内核。它提供能力表、消息化调用、故障遏制和生命周期隔离；同一 realm 内的死循环/内存泄漏仍能拖住整个 realm。需要强隔离的纯计算/网络服务走 B（Worker），但不会在 4GB Celeron 上开 20 个 Worker。

详细机制见 `ARCHITECTURE.md`，架构合同见 `MICROKERNEL.md`。
