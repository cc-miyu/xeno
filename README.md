# Miyu 27.3.13 · Xeno

Firefox 侧栏 + 页面动作 + 本机 OpenCode。**逻辑微内核 + 20 个运行时服务**，能力调用只走窄端口，网络服务 `net.fetch` 是唯一的 Worker 隔离试点。

## 这版是什么

27.3.5 修复三处阻断级问题：`qa/check.mjs --strict` 缺少工具/配置/解析失败时不再跳过误报通过；`redirect-guard` 缺失时 `net.fetch` Worker 不再继续启动（fail-closed）；点击 `target="_blank"` 或脚本新开标签页时自动识别新页、切到前台并给回执，避免模型停在旧搜索页重复点击。此前的 file/DNS 隔离、真实模型 ID、QA/契约入口与权限审计修复全部保留。

- `src/core/` 只留微内核机制：注册、路由、能力、生命周期。它不是服务，不参与服务依赖图。
- `src/lib/` 收无状态纯逻辑：schema、文本、命令解析、意图策略、工具表、动效、网络地址判定。服务可以直接 import，不再为纯函数建服务。
- `src/services/` 只保留有生命周期、有状态、有外部副作用的运行时服务。
- **17 个 JS 服务 + 3 个 Python 本机服务 = 20 个运行时服务。**
- 页面注入包当前实测约 48.3KB；门禁口径是软线 48KB（只提示）、硬线 96KB（阻断），不是旧文档写的 30KB。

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
| content | `browser.page` | 叶子 realm，注入一个页面代理；不建 registry，页面包软线 48KB / 硬线 96KB |
| local runtime | `relay.host` `runtime.cli` `runtime.deploy` | Python asyncio/CLI/部署，走本机 relay，不进 JS 能力图 |

`net.fetch` 是 B 侧试点：`src/workers/net.worker.js` 在独立 Worker 里跑 `fetchText / search / postJSON`；主 realm 的 `create()` 是明确的死门，没有 Worker 时返回 `E_WORKER_DOWN`，**不会偷偷退回主线程 fetch**。`src/entries/background/redirect-guard.js` 通过 `webRequest` + `dns` 在 worker 的 GET 落到本机/内网/元数据前取消请求。

## 快速开始

```bash
npm ci
npm test                     # QA 行为回归：qa/test-*.mjs + qa/gate-check.mjs
node tools/build.mjs
node tools/gates.mjs         # 静态门 + 构建检查 + 可复现打包
node tools/contracts.mjs     # 隐式契约：真实运行测试并核对源码标记
node qa/check.mjs            # 第三方验证（需要外部 QA 工具链，见 qa/README.md）
MIYU_RUNTIME_URL=... MIYU_XPI_URL=... npm run release:check  # 构建/QA 回归/第三方验证/门禁/契约/Ruff/审计/打包
```

说明：`qa/check.mjs --strict`（存量 ESLint/Sonar 复杂度与安全规则告警）和 `ruff check python/`（存量 64 条 Python lint）目前不会全绿，`release:check` 会在对应步骤如实失败；QA 行为回归、构建门禁、隐式契约和审计均已全过。

构建与打包：

```bash
node tools/build.mjs
node tools/package.mjs
```

产物在项目根（版本号 27.3.5）：

- `miyu-sidebar-27.3.5.xpi`
- `miyu-runtime-27.3.5.tar.gz`
- `miyu-27.3.5-src.tar.gz`（含 `qa/` 与 `.gate-baseline.json`，不含 `history/`、`dist/`、`node_modules/`）
- 提供下载地址时由 `tools/package.mjs` 生成 `install-27.3.5.fish` / `install-27.3.5.py` / `upgrade-27.3.5.fish` / `upgrade-27.3.5.py`
- `SHA256SUMS-27.3.5` 以打包输出为准

安装器与包哈希以实际打包产物为准；不要拿旧版本文件改名。

## 目录

```text
src/core/       微内核：errors clock log bus safe service kernel capabilities worker
src/lib/        无状态纯逻辑与命令/意图/工具表/网络地址判定
src/services/   17 个 JS 服务
src/workers/    B 侧隔离 Worker
src/entries/    background / content / panel 三个组合根
contracts/      JSON 契约与样例（含 quality.json 质量作业账本）
qa/             行为回归脚本 + 第三方验证入口
python/         3 个本机服务 + 安装/升级模板
tools/          构建、门禁、契约、审计、测试、打包、归档
```

## 已验证与未验证

当前工作区实际跑过的结果写在 `QUALITY.md` 与 `EVIDENCE-27.3.5.md`。安装器不再从本机 OpenCode 配置读取密码，首次需要在侧栏「钥匙」里手填一次。没有真机 Firefox 的环境里，不会把 jsdom/Node 测试写成“Firefox 已验收”；`file:` 权限边界、`dns` 守卫在真实扩展里的行为、Worker 的扩展权限、CORS、HD610 页面包时延、旧 OpenCode 兼容矩阵需要真机复核。

## 设计边界

这是 **A 逻辑微内核**，不是 seL4/QNX 的地址空间微内核。它提供能力表、消息化调用、故障遏制和生命周期隔离；同一 realm 内的死循环/内存泄漏仍能拖住整个 realm。需要强隔离的纯计算/网络服务走 B（Worker），但不会在 4GB Celeron 上开 20 个 Worker。

详细机制见 `ARCHITECTURE.md`，架构合同见 `MICROKERNEL.md`。
