# ADR 0017：命令目录、路由与执行前闸门

- 状态：已接受（21.1.0）；21.1.1 只清理死代码与幽灵 bug，目录长度与入口形状不变，模式判定与严格空集语义按本 ADR 修正
- 范围：`src/lib/tools`、`src/lib/intent`、`agent.loop`、`tool.executor`
- 不涉及：模型选择、UI、Python 中转、供应商缓存

## 背景

七条参考视频给了很多“大 Agent”做法，但 Miyu 当前只有 18 个内部命令、1 个对外
`miyu(cmd, body)` schema、单浏览器页面。直接照搬 200 工具级的 BM25/向量检索，会为
18 个工具造一套没有收益的索引；直接拆多 Agent 角色，也会把一条本地链路拆成更多
进程和更多失败点。21.1 只取四条能落到现有边界的工程原则：

1. 候选集过载会让命中率下降，先做领域分组、单一职责和禁用场景，不是先加描述。
2. 发现与执行解耦：全局极简索引 → 意图/权限过滤 → 选中后才给完整参数与校验。
3. 写操作是同一页面上的串行资源；只读可以并行，有状态写不能池化。
4. 规则、负样本、测试证据进仓库；高风险改动先做影响分析。

## 决策

### 1. 保留单入口，目录分两层

对外仍只有一个 `miyu` function schema。`toolDoc` 的 18 套完整说明（1,847 字符）
拆成：

- `catalogDoc`：18 条“短名 + 一句职责 + 截短用法”，固定进 system，约 1,055 字符；
- `candidateDoc`：只给本轮命中的 4–6 个命令，带“用法 / 不要 / 返回”，放用户消息尾部。

system/tools 的前缀只由稳定内容决定，候选详情不进入前缀。这样既不改供应商前缀缓存，
也不让模型每轮背 18 套完整约束。

**不采用**：为 18 个命令建向量库、BM25 或 embedding。工具数到 50+ 再按 ADR 重新评估。

### 2. 工具目录是一份事实源

`definitions.js` 的 `TOOL_META` 统一补：

| 字段 | 用途 |
|---|---|
| `brief` | 目录里的一句话 |
| `notFor` | 负样本：什么时候不该用 |
| `effect` | `read / net / nav / write / destructive` |
| `stateful` | 是否依赖当前标签、登录态、焦点 |
| `concurrency` | `safe / serial / lease` |
| `resident` | 是否常用常驻（当前用于审计，不改变目录条数） |
| `returns` | 返回形状 |

`browser_storage` 的 `list/get`、`browser_data` 的 `list/search/open`、`browser_clip` 的
`read`、`browser_tab` 的 `list`、`browser_act` 的 `list_windows` 由 `effectOf(name, args)` 按 action 降为 `read`；工具级 `destructive` 不能把一次
“读 cookie”误拦成清空。

### 3. 前置过滤只收窄，不静默删工具

`allowedVerbs(route)` 是纯函数：

- 核心只读兜底永远在：`read / query / wait`；
- 证据强（非 fallback 且候选分 > 0.7）：取前 5 个命中动词，并上核心兜底；
- 证据弱：回落模式默认 10 个，避免词表没覆盖到的新说法直接漏工具。

`planRoute()` 把“证据 → 候选动词 → 实际允许工具 → why”收在一处，`loop` 不再自己拼
allowlist。

### 4. 负样本与否定句

- 每个候选详情都带 `notFor`，例如 `browser_act` 明确“不要替代 click/type/open/tab/back”；
- `commandRoute` 的 `hintHits` 按最长优先、按文本区间去重，解决“新标签页/新标签”
  重复计数把 `tab` 虚高；
- 同一小句内的“不要/别/不用/禁止”会抑制对应动词；`不要忘记点击` 这类“否定词修饰
  忘记”保留点击；只命中否定句的动词即使走弱证据默认集也会被剔除，不再放回来。

### 5. 执行前双保险

`control.beginCall` 与 `executor.run` 都检查 `task.allowed`：

- 越界抛 `E_TOOL_ROUTE`，回执列出可用集合；
- `inspect` 只放 `read/net`，`research` 再放 `nav`；写/破坏性动作必须走 `act`；
- `destructive` 在 `inspect/research` 下抛 `E_TOOL_EFFECT`；
- 两个错误码都登记在 `kernel/errors.js` 的 `CODES`，不会被降成 `E_INTERNAL`。

这不是完整权限系统。Firefox 扩展权限、租户、加密仍按 `SECURITY.md` 的现有边界，
21.1 只补“本轮候选 + 模式”的执行前闸门。

### 6. 并发只认显式元数据

`parallelSafe(name)` 只看 `concurrency === "safe"`。只有一批调用全部是 `safe` 才并行：

- `browser_read / query / fetch / search` 为 `safe`；
- 点击、输入、按键、滚动、导航、storage、data、html 为 `serial`；
- `lease` 枚举保留，但当前没有按标签页租约的实现，不假装有。

同一页上的写操作不池化，两个点击不会抢同一页。

### 7. 轨迹可复盘

`executor` 的 history 每行带 `effect/stateful/concurrency` 和 `trace`：
`mode/step/selected/candidate/allowed/commands/repeat`。`control.route` 另存
`commands/allowed/why`。复盘时能回答“当时候选是什么、为什么选它、有没有越界”，
而不是只看一句“工具失败了”。

## 结果

`bench/routing.bench.mjs` 56 条本地夹具：

- top1 100%、top3 100%、allow 100%、avoid 100%、平均候选 4.4；
- 这是**夹具拟合**，不是线上模型命中率；真实模型仍可能选错，执行前 allowlist 是兜底。

目录体积：全量 `toolDoc` 1,847 字符 → `catalogDoc` 1,055 字符（约 57%）；
4 个候选的 `candidateDoc` 实测约 0.6k 字符（随候选数量和字段变化）。

## 不做

- 不为 18 个工具上向量检索；
- 不把 Miyu 拆成多 Agent 角色；
- 不为了“看起来快”删掉执行前校验；
- 不把夹具 100% 写成生产准确率；
- 不把 `lease` 写成已实现；
- 不把 Node 微基准写成真实 Firefox + HD610 的端到端数据。

## 后续

1. 在真实 Firefox + HD610 上测路由改动后的 TTFT / CPU / 长稳；
2. 采集真实调用频次，验证“常驻 5 个”的合理性；
3. 工具数超过 50 时重新评估检索；超过 24 时评估拆少量 function schema；
4. 需要多标签并发时再实现按 tab 的 lease，不在当前版本造空壳。

## 21.1.1 清理记录（2026-11-29）

这一版不新增盒子、不改目录长度，只做静态审计后的收口：

- 删除确认死导出/死常量：`toolDoc` 兼容回退、`metaOf/verbsOfTools/routePacket`、
  `browser.tabs.reload` 包装、`model.catalog` 的 8 个未外部调用 op、`contracts.words`、
  `NEED_TARGET`、`parseLine`；`pendingTimers/flushTimers` 因测试与长稳仍在使用，保留但不在生产热路径。
- 模式判定收口到 `intent.modeOf`，`control.routeOf(needTools, mode)` 不再摸文本；
  `DO` 与 `ACT` 共用同一套动作词，避免“能识别动作但没有工具”的死路。
- 显式动作优先于 `research`，避免“整理报告 + 点击导出”被 research 的 write 闸门拦掉。
- `browser_html` 只开新标签、不改当前页，inspect/research 允许它渲染报告页。
- 严格 allowlist：`planRoute` 在命令路由存在时不再回退全量；`task.strict` 与
  `trace.strict` 让控制面和执行端都按空集合拒绝，而不是把空集合当“不限制”。
- 写操作失败也清只读缓存；协议模式失败两次也回滚；UI 工具回调异常不反过来杀死工具。
- 活动标签每个工具前重新取，`browser_act` 页内动作使用任务 tabId，避免切标签后点错页。

路由夹具仍是 56 条，top1/top3/allow/avoid 100%、平均候选 4.4；
`wantsTools → modeOf → commandRoute` 的真实路径 `prod_allow_pct` 也是 100%、`prod_misses: []`。
这仍只是本地夹具，不是线上模型命中率。`lease` 仍是枚举，未实现。
