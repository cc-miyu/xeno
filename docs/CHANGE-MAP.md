# Miyu 26.0 改动影响面地图

这张图只回答一个问题：**我想改一处东西，会连带碰到什么、什么会立刻变红。**
`CALL-MAP.md` 管“请求怎么流”，这张管“动手前先看哪里”。

---

## 一、我要改的东西在哪

| 我想改 | 打开这个 | 不要碰 |
|---|---|---|
| 面板的布局/文案/交互 | `src/services/ui.shell/impl/panel-*.js`（31 个） | 别在 `entries/panel.js` 里写逻辑，它只有 34 行 |
| 给模型的工具清单和参数 | `src/lib/tools/definitions.js`（452 行，18 个工具，唯一工具表） | 别在其他文件里再声明一份 schema |
| 用户打什么词触发哪个工具 | `contracts/commands.json` | 别在这里写参数校验 |
| 报错时用户看到的话 | `src/core/errors.js` 的 `CODES`（31 条） | 面板里有自己的场景文案，改这里不会改那两句 |
| 找哪个模型、走哪条线路 | `src/services/model.catalog/impl/{pick,route}.js` | 别在 agent.loop 里写“选模型”的逻辑 |
| 一轮对话怎么跑 | `src/services/agent.loop/impl/loop/{talk,talk-turn,talk-context}.js` | 别在这里发 HTTP |
| HTTP 怎么发、流怎么收 | `src/services/transport.gateway/impl/{call,legacy}.js` | 别在这里判“这一轮还要不要继续” |
| 点页面、读页面 | `src/services/browser.{tabs,page}/impl/` | 别在 tools 层直接调 `browser.*` API |
| 本机中转（Python） | `python/miyu/*.py` + `contracts/relay.json`（5 条路由） | 别写死端口，49380 只在 config 里 |
| 配置有哪些字段 | `contracts/config.json`（32 个字段） | 别在 UI 里另做一份字段名校验 |

---

## 二、十种改动的连锁反应

### 1. 加一条错误码

必改 `src/core/errors.js` 的 `CODES`：`{ retryable, title, tip }`。

**必须顺带看** `src/services/model.catalog/impl/health.js` 的 `heatOf()`。
它默认 `return COOL_MS`（5 分钟），新码不在这里登记，就等于“报一次错冷却模型 5 分钟”。
这是本仓最典型的一处**改了不会报错、但行为变坏**的地方。

会红：gates「错误码全部登记且字段齐全」（名字、`retryable`、非空 `title`、非空 `tip` 逐个查）、
`tests/js/kernel.spec.mjs`（遍历 CODES 查 title 非空）。

这条门禁以前只查名字在不在表里。变异实验删掉一条 `tip`，34 组一道没红；
而 `MiyuError` 用 `row.title` 兜 `message`、`row.tip` 给模型下一步指令，缺了就是用户看到空白、
模型收到空指令。补上字段完整性之后，它当场抓出一条真的：`E_SERVICE_CYCLE` 还留着老格式
`{kind:"internal", retry:false}`——上一轮删 `kind` 的正则漏了它（`{` 后没空格），
也正因为字段名写成 `retry` 而不是 `retryable`，它一直没被任何检查碰到。

不会红：`domain.spec.mjs` 只断言了 5 个码的 heatOf，新码不在其中——**这条靠人记，不靠测试**。

```
node tools/gates.mjs && node --test tests/js/kernel.spec.mjs tests/js/domain.spec.mjs
```

### 2. 改一句错误文案

只动 `errors.js` 的 `title`/`tip`。这两列会进模型上下文（`tip` 是给模型看的下一步指令）和面板 toast。
`ui.shell` 另有自己的场景文案（如 `panel-boot.js` 的“还没勾模型…”），两套互不影响。

会红：无（除非把 title 改成空串）。

### 3. 加一个工具

两处必改：`definitions.js` 的 `TOOLS`（name/label/desc/args/need）+ `contracts/commands.json`（触发词）。

会红：gates「命令契约与工具表一致」「契约 op 都有消费方」「总线 op 全部登记」；`tools.spec.mjs`、`op-contract.spec.mjs`。

### 4. 改一个工具的入参

`definitions.js` 的 `args`（模型看到的 schema）+ 执行侧服务的 `op` 定义。
两边字段名不一致时，gates 不报，只有运行时才会出 `E_TOOL_ARGS`。

会红：`op-contract.spec.mjs`、对应服务的 spec。

### 5. 加一个服务

新建 `src/services/<name>/{index.js, impl/, service.json, contracts.json}`，再在**调用方**的 `service.json` 的 `requires` 里加一条。

会红：gates「服务清单」「服务边界：跨服务只认 ctx.port」「入口与构建模板可达全部 JS 文件」；`services.spec.mjs`、`microkernel.spec.mjs`。

### 6. 加一条跨服务调用

只能用 `ctx.port("服务名.操作")`。直接 `import` 别的服务的 `impl/` 会被 gates 挡下。

会红：gates「服务边界」。

### 7. 改 UI 面板

文件都在 `src/services/ui.shell/impl/`。动 CSS 动画时注意 gates 的「GPU 合成」「低功耗」两组：只允许 transform/opacity 过渡，无限动画必须可停止。

会红：`ui.*.spec.mjs`（14 个）、gates「低功耗」「GPU 合成」「UI 层叠」。

### 8. 改契约

`contracts/` 下 9 份 json 都带 `version` 字段，改动后要一起升。

会红：gates「契约版本字段齐全」「契约 op 都有消费方」、`actions.contract.spec.mjs`。

### 9. 升版本号

要同步的 11 个文档戳：`README.md`、`ARCHITECTURE.md`、`QUALITY.md`、`BENCHMARKS.md`、`MICROKERNEL.md`、`contracts/quality.json`、`bench/host.bench.mjs`、`perf/{profile,paint,ui}.bench.mjs`、`tools/gates.mjs`。
另加 `package.json`+lock、17 个 `service.json`、9 份 `contracts.json`。

会红：gates「版本卫生」（根目录出现旧版 RELEASE/EVIDENCE 也在这里报）、「产物清单与版本一致」。

### 10. 改 Python 中转

`python/miyu/*.py` 的路由必须与 `contracts/relay.json` 的 5 条一一对应，端口只能来自 config。

会红：gates「Python 全部可编译」「Python 路由」「端口单一来源」「端点声明与消费一一对应」、`relay*.spec.mjs`。

---

## 三、验证分两道门（不是靠自觉，是靠机器算）

视频里那句“按风险分两道门、高风险的交给独立闸门，人只接拍板题”，落到这个仓就是两件事：

```
npm run verify        # 门 1：日常改动用。机器算出这次改动会碰到哪些 spec，只跑那些
npm run verify:full   # 门 1 强制全量（快照丢失 / 你心里没底时）
npm run release:check # 门 2：发布用。全量测试 + 变异实验 + 覆盖率 + 契约 + 审计 + 打包
```

门 1 的规矩写死在 `tools/verify.mjs` 里，**人只能往上加，不能往下减**：

| 情况 | 自动变成 |
|---|---|
| 改了 `contracts/`、`src/core/`、`tools/` | 全量（契约和底座变了，依赖图不可信） |
| 改了七个高风险位置（eval 闸门、页面动作、重试消费点、冷却、动效入口、内容脚本装配） | 全量（这类错不会红，只会静默） |
| 一次动了 40 个以上文件 | 全量 |
| 改到一个**没有任何 spec 依赖**的文件 | 直接打“盲改”警告，不静默放过 |
| 上次跑红了 | 快照不更新，下次还是同一批（避免半途失败的那部分被跳过） |

实测（2 核机器）：

| 命令 | 实测 | 说明 |
|---|---|---|
| `npm run verify`（首次 / 全量） | **约 350 秒** | gates 22.8s + 68 个 spec 325s |
| `npm run verify`（改一个错误码） | **约 30 秒** | gates + 依赖 `errors.js` 的那几个 spec |
| `npm run test:fast` | 8.3 秒 | 只有 6 个 spec，拿它当“改完了”会漏 |
| `npm run release:check` | **8–10 分钟** | 门 2，含变异实验和覆盖率 |

这张表跑绿只代表**可以继续改**，不代表可以发。发布只认门 2。

### 试过、不成立的一条路（别再试第二遍）

想让 20 个 spec 共用一个进程，省掉各自 `import jsdom` 的 12.5 秒（这是 325 秒里约 134 秒的来源）。
实测 `node --experimental-test-isolation=none`：

- 三个重 jsdom 的 spec：**48.5 秒 → 16.0 秒**，快 3 倍，47 条全过；
- 但全量跑出 **10 条假红**。根因不是 fetch 被改写（那是表层，已经给四个 spec 补上了全局还原），
  而是 `src/entries/background.js` 有模块级 `cfg` / `relayStarted`，`background-helpers.js` 有模块级
  `confirms` Map —— 测试靠 `import("…?case=2")` 开出新模块实例来模拟“重启”，
  而同进程下不带查询串的依赖仍是同一个实例。

结论：**这条路被架构挡着，不是被测试写着**。要开它得先把 `entries/*` 的模块级状态收进实例，
那是另一件事，不是验证提速。别把这两件事混在一起做。

## 四、两个"惩罚机制"，改错误语义时要同时想

同一个错误会触发**两套独立惩罚**，入口不同、条件不同：

| 机制 | 由谁决定 | 效果 |
|---|---|---|
| 网关内重试 | `CODES[code].retryable` | `transport.gateway/impl/call.js` 决定要不要再发一次 |
| 模型冷却 | `health.js` 的 `heatOf(code)` | 这个模型 5 分钟内不再进候选 |

所以“让某个错误不重试”和“让某个错误不冷却”是两件事。
只改 `retryable` 不动 `heatOf`，会得到“不重试但仍被冷却 5 分钟”——上一轮 `E_TOOL_BLOCKED` 踩的就是这个。

### 26.0.4：这套判据本身漏了两种情形

上面那张表说清了"两套惩罚"，但没写**惩罚记在谁头上**、以及**判据该看类还是看这一次**。
这两点都是 26.0.4 补的，改错误语义前必须知道：

1. **记账对象是"当次失败的模型"**。`call.js` 的记账在内层 `catch`，每失败一次记一次。
   如果把它挪回最外层，`curId` 已经被换成备用线了：换线成功时主线的坏账被抹掉，
   下一轮还会先撞一次坏线；换线也失败时账全落在备用线上。这是 26.0.4 修的⑩。
2. **`heatOf` 先读实例的 `retryable`，再回落码表**。`coerce` 会把 404 这类失败收成
   `retryable: false`（请求写错了，重发无用）。只看码表就会把它记成 5 分钟线路故障。这是⑫。

还有一条与错误语义相邻的：**有明确 4xx 时不要按文案猜**。
`coerce` 的文本分类只服务"没有状态码的裸错误"；4xx 一律走状态码语义
（402 → 额度、408 → 超时、409/425 → 网络、其余 → 不可重试的动作错）。
以前文本猜测排在 4xx 前面，`/断|cut|closed/` 会命中"判断""诊断"，把请求写错当成断流。这是⑬。
