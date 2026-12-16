# Miyu 27.3.1 质量手册

## 不变量

### 内核

- 内核只有注册、路由、能力、生命周期四件机制；`src/core` 不 import 任何服务。
- 服务之间禁止直接 import；跨服务只能 `ctx.port` / `ctx.call`。
- `ctx.api` 不得在 `src` / `tests` / `tools` 出现；旧内核服务 `kernel` 不得回到服务图。
- `grants` 的 key 必须是 `requires` 子集；授权 op 必须存在于目标 `provides`。
- 没有 grant 的调用必须在路由层拒绝，禁止“先调用再检查”。
- 换盒后旧 generation 的 Promise 不能污染新盒统计。
- 一个有依赖的服务不能被 `unplug`；在途调用 drain 超时要物理 abort。

### Worker

- `net.fetch` 必须是 `isolation: "worker"`，`worker` 文件必须存在且被打包。
- Worker 内只允许 `fetchText / search / postJSON`；主 realm 的 `net.fetch` 不能回退到本地 fetch。
- Worker 崩溃后 health 必须立即变 `down`，下一次调用立即失败，不能等默认 30 秒超时。
- `workerTimeoutMs` 只接受正数；undefined 用 30s，0/负数/NaN/Infinity/字符串在启动前拒绝。
- Worker 服务不能热换盒。

### 源码边界

- 纯逻辑只能在 `src/lib`，不得再建 `contracts` / `context.prompt` / `intent.router` / `tool.registry` 服务。
- 服务外的网络、计时、动效、日志、错误构造必须在各自唯一门收口。
- 不得保留上一代 release/evidence/perf 产物在源码根；只允许 `history/` 归档。
- 单文件 ≤ 300 行；无 TODO、空 catch、`var`、深拷贝胶水、旧 race 字段。
- UI 首屏仍必须有三条可执行命令；低功耗档不跑无限动画，流式约 40ms，DOM 有硬上限。

## 静态门

`node tools/gates.mjs` 当前覆盖：

1. 20 个运行时服务清单（17 JS + 3 Python）+ 3 个开发期清单，版本/契约一致。
2. 源码根清理：无临时脚本、设计产物、`__pycache__`、旧构建替换。
3. 版本卫生：源码根无旧版 RELEASE/EVIDENCE/SHA/AUDIT 与旧 perf 快照，源码目录无 23/24 显式版本号。
4. 服务边界：跨服务 import 直接失败；只允许自身、`core`、`lib`、entry/worker。
5. 入口可达：三个 entry + 声明的 Worker 必须走到所有 JS 文件，无死代码。
6. 全局能力收口：计时、动效、日志、网络、错误构造。
7. 命令契约：56 条样例、18 个工具、37 个页面/标签动作。
8. 配置契约字段。
9. dist 清单版本/必备文件/sidebar 注入。
10. Python 可编译。
11. 本机 relay 四条路由。
12. 入口层行数预算。
13. 单文件行数、TODO/空 catch/var/深拷贝/race 遗留。
14. 文档版本与配置迁移。
15. 22.0 无朗读链路。
16. 低功耗动画/模糊/合成层/DOM 上限/40ms 合流。
17. 缓存命中 100 轮前缀回放。
18. UI 层叠与 420px 内缘。
19. GPU 关键帧只动 transform/opacity。
20. 18.0 热路径：无 Proxy、微任务总线、复用 SSE 数组、asyncio 中转。
21. 可复现构建：xpi/runtime/source 两次打包 SHA 一致。
22. 包体预算：bg 225KB、page 33KB、app 105KB、dist 520KB（27.0.8 实测 dist 491KB、bg 225.9KB、app 101.9KB、page 35.0KB）。
23. 静止态大面积图层不带 3D 变换：`.app-bg` 的静态 `transform` 出现 `translate3d/translateZ/matrix3d/rotate3d/scale3d` 即失败；滚动期提层、停手 220ms 回落 2D 由单测钉住。
24. 首屏与落屏有浏览器基线：`bench/boot-render.bench.py --noise`，同机页面自身 FCP 81ms、流式 60 块 0 长帧。

## 测试

- JS：`npm test`，66 个 spec、525 项；`npm run test:fast` 只跑核心回归。
- 微内核合同：能力拒绝、幽灵 grant、故障遏制、Worker 正常/崩溃/清单外 op。
- Python：`python3 -m unittest discover -s tests/py -q`，47 项（1 skip）。
- 契约：13 组全过。
- 变异：8 个，全部 killed（完整跑，不只锚点检查）。
- 关键覆盖率：8 组，均 ≥85% 行、≥75% 分支。
- 发布总检：`MIYU_RUNTIME_URL=... MIYU_XPI_URL=... npm run release:check`，9 步，失败即停。

具体数字、命令输出和包哈希写进 `EVIDENCE-27.0.8.md`，不以“应该通过”代替实测。

## 未验证边界

以下没有真机 Firefox/目标硬件证据，不得写成已验收：

- `new Worker(runtime.getURL("net.worker.js"))` 在真实扩展里的启动与 host permission 继承。
- Worker 内跨域 fetch 的 CORS/权限行为。
- HD610 真机帧率与 GPU 预处理收益。
- 旧 OpenCode 版本的完整兼容矩阵。
- relay 90 秒空闲重连的真机时序。
- 安装器在 CachyOS/fish 与 Linux Python 环境的端到端安装。

## 回归口径

- 先跑直接覆盖合同的检查，再跑全量 JS、静态门、Python、契约、变异。
- 任何失败按“明确缺陷 / 契约冲突 / 环境问题 / 证据不足”分类，不为了全绿改预期。
- 包体变化必须能由构建输出复算；没有 A/B 不写性能收益。
