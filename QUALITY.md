# Miyu 27.3.14 · Xeno 质量手册

## 不变量

### 内核

- 内核只有注册、路由、能力、生命周期四件机制；`src/core` 不 import 任何服务。
- 服务之间禁止直接 import；跨服务只能 `ctx.port` / `ctx.call`。
- `ctx.api` 不得在 `src` / `qa` / `tools` 出现；旧内核服务 `kernel` 不得回到服务图。
- `grants` 的 key 必须是 `requires` 子集；授权 op 必须存在于目标 `provides`。
- 没有 grant 的调用必须在路由层拒绝，禁止“先调用再检查”。
- 换盒后旧 generation 的 Promise 不能污染新盒统计。
- 一个有依赖的服务不能被 `unplug`；在途调用 drain 超时要物理 abort。

### Worker / 网络 / 本地文件

- `net.fetch` 必须是 `isolation: "worker"`，`worker` 文件必须存在且被打包。
- Worker 内只允许 `fetchText / search / postJSON`；主 realm 的 `net.fetch` 不能回退到本地 fetch。
- Worker 崩溃后 health 必须立即变 `down`，下一次调用立即失败，不能等默认 30 秒超时。
- `workerTimeoutMs` 只接受正数；undefined 用 30s，0/负数/NaN/Infinity/字符串在启动前拒绝。
- Worker 服务不能热换盒。
- `browser_fetch` 初始 URL、最终 `res.url`、`webRequest` 重定向和 `dns.resolve` 结果都过共享私网判定；解析失败/空结果 fail-closed。
- `file:` 不在 tab/storage URL 白名单，`open` / `tab new` / `new_tab` / `new_window` / 页面读取 / 识屏准备层均拒绝；即使 Firefox 手动开启文件 URL 权限也不放进模型上下文。

### 源码边界

- 纯逻辑只能在 `src/lib`，不得再建 `contracts` / `context.prompt` / `intent.router` / `tool.registry` 服务。
- 服务外的网络、计时、动效、日志、错误构造必须在各自唯一门收口。
- 不得保留上一代 release/evidence/perf 产物在源码根；只允许 `history/` 归档。
- 单文件 ≤ 300 行；无 TODO、空 catch、`var`、深拷贝胶水、旧 race 字段。
- UI 首屏仍必须有三条可执行命令；低功耗档不跑无限动画，流式约 40ms，DOM 有硬上限。

## 静态门

`node tools/gates.mjs` 当前覆盖 39 组构建期检查，主要包括：

1. 20 个运行时服务清单（17 JS + 3 Python）+ 3 个开发期清单，版本/契约一致。
2. 源码根清理：无临时脚本、设计产物、`__pycache__`、旧构建替换。
3. 版本卫生：源码根无旧版 RELEASE/EVIDENCE/SHA/AUDIT 与旧 perf 快照，源码目录无 23/24 显式版本号。
4. 服务边界：跨服务 import 直接失败；只允许自身、`core`、`lib`、entry/worker。
5. 入口可达：三个 entry + 声明的 Worker 必须走到所有 JS 文件，无死代码。
6. 全局能力收口：计时、动效、日志、网络、错误构造。
7. 命令契约：53 条样例、18 条候选提示、工具表与动作契约一致。
8. 配置契约字段齐全。
9. dist 清单版本/必备文件/sidebar 注入。
10. Python 全部可编译。
11. 本机 relay 5 条路由。
12. 入口层行数预算。
13. 单文件行数、TODO/空 catch/var/深拷贝/race 遗留。
14. 文档版本与配置迁移。
15. 无朗读链路。
16. 低功耗动画/模糊/合成层/DOM 上限/40ms 合流。
17. 缓存命中 100 轮前缀回放。
18. UI 层叠与 420px 内缘。
19. GPU 关键帧只动 transform/opacity。
20. 热路径：无 Proxy、微任务总线、复用 SSE 数组、asyncio 中转。
21. 可复现构建：xpi/runtime 两次打包哈希一致。
22. 包体预算：bg 230KB、app 105KB、page 软线 48KB / 硬线 96KB、dist 550KB（27.3.3 实测 dist 546KB、bg 229.9KB、app 102.6KB、page 48.3KB，超软线 0.3KB 只提示不拦）。
23. 静止态大面积图层不带 3D 变换；滚动期提层、停手 220ms 回落 2D 由单测钉住。
24. 首屏与落屏浏览器基线脚本 `bench/boot-render.bench.py --noise` 保留，非每轮发布必跑。
25. 源码净行数基线 `.gate-baseline.json` 纳入源码包与 git；clean checkout 也检查净增上限。

## 测试

- 行为回归：`npm test`（等同 `node tools/test.mjs`），依次跑 `qa/test-*.mjs` 16 个脚本 + `qa/gate-check.mjs` = 17 个脚本，全过才退出 0。
- 覆盖主题：网络/重定向/DNS、file 本地文件隔离、回退模型 ID、剪贴板确认、QA strict 缺工具/解析失败 fail-closed、guard 缺失不启动 Worker、点击新开标签页识别/切页/回执、标签复用、命令快照、页面收集/标签/等待/动作、模型换线与多号、思考块/提示词、工具风险闸门。
- 旧的 `tests/js` 66 个 spec 与 `tests/py` 47 项 Python 单测已在 2026-12-14 移除，不再存在；现在没有 Python 单测套件，Python 只做编译检查与 ruff 静态检查。
- 隐式契约：`node tools/contracts.mjs`，13 组全部真实运行对应测试脚本并核对源码标记，不再只检查测试名称字符串。
- 第三方验证：`node qa/check.mjs`（需要外部 QA 工具链，路径见 `qa/README.md`）；`--strict` 还包含存量 ESLint/Sonar 复杂度与安全规则告警，当前不会全绿，输出即实情。
- 发布总检：`MIYU_RUNTIME_URL=... MIYU_XPI_URL=... npm run release:check`，8 步（构建、QA 回归、第三方验证、静态门禁、隐式契约、Ruff、安全/重复审计、构建并打包），失败即停；Ruff 已安装但报错会失败，未安装才跳过。
- 质量契约账本：`contracts/quality.json` 的 source/test 路径都为当前存在文件，版本戳随包版本由 gates 校验。

具体数字、命令输出和包哈希写进 `EVIDENCE-27.3.5.md`，不以“应该通过”代替实测。

## 未验证边界

以下没有真机 Firefox/目标硬件证据，不得写成已验收：

- `new Worker(runtime.getURL("net.worker.js"))` 在真实扩展里的启动与 host permission 继承。
- Worker 内跨域 fetch 的 CORS/权限行为。
- `file:` 页面拦截、`dns.resolve` 权限与 DNS 守卫在真实扩展里的行为。
- `clipboardRead` 在 Firefox 115+ 的真实权限弹窗/用户手势时序。
- HD610 真机帧率与 GPU 预处理收益。
- 旧 OpenCode 版本的完整兼容矩阵。
- relay 90 秒空闲重连的真机时序。
- 安装器在 CachyOS/fish 与 Linux Python 环境的端到端安装。

## 回归口径

- 先跑直接覆盖合同的检查，再跑全量 QA 回归、静态门、契约、审计。
- 任何失败按“明确缺陷 / 契约冲突 / 环境问题 / 证据不足”分类，不为了全绿改预期或吞错。
- 包体变化必须能由构建输出复算；没有 A/B 不写性能收益。
