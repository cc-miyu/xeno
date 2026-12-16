# 0014 14.0.0 企业级质量门与单线状态机

## 背景

13.x 的调度器、传输层和配置迁移已经能用，但结构仍是“一个文件扛一段流程”：调度规则、状态编排、文本对齐混在一个闭包里；本机老路的协议常量、提示词拼装、SSE 读取也塞在同一个 transport；升级只靠人盯，没有硬门。

14.0.0 的目标不是再加功能，而是把“能用”变成“换一个人也能维护、换一台 4GB 机器也不红”：

- 调度器拆成 `policy.js`（纯策略）、`align.js`（纯文本对齐）、`scheduler.js`（状态机）；
- 本机老路拆成 `protocol.js`（纯协议/文本）、`legacy.js`（SSE + 消息表兜底）、`local-opencode.js`（接线与探测）；
- 配置字段统一为 `candidates`，带 schema 2 迁移；
- 新增 `QUALITY.md` 与 13 组静态门，未过门不进打包。

## 关键决定

### 1. 单线不变式写进策略层

`failoverOf` 收到 `laneCount <= 1` 时永远返回空，单条候选不会被调度器主动掐死。首字和整轮超时归网关；备用切换只发生在多候选。

### 2. 策略与编排分离

- `policy.js` 不 import timer / 网络，只接收时间戳和 lane 快照，单测直接喂数据；
- `scheduler.js` 只做 Promise、状态、abort 和事件转发；
- `align.js` 只做“能不能接、接哪一段”，不做 IO。

这样“为什么换线”和“怎么换线”可以分别回归，不用起网关。

### 3. 计时器不再跟着每个 chunk 重排

13.x 有两个隐蔽的 CPU 热点：

- `clock.turn.touch()` 在每个 SSE chunk 上 `clearTimeout + setTimeout`，把整轮 300s 计时器重排几千次；
- `sse.events` 为每次 `reader.read()` 建一个 idle `setTimeout`，读完再 cancel。

14.0.0 改为：

- `turn.touch()` 只做存活标记，总超时从开轮时刻算；
- SSE 用**一个** watchdog 覆盖整段流，每 `idleMs` 检查一次最后字节时间；
- 本机老路只在“第一口”挂 300ms 探针，后续 `reader.read()` 不再逐块建 timer，静默收尾交给轮询任务。

### 4. 质量门是发版前置条件

`node tools/gates.mjs` 新增：单文件 ≤ 480 行、`index.js` ≤ 90 行、无 TODO / 空 catch / `var` / 深拷贝胶水 / 旧 race 命名、文档版本一致、旧配置迁移可消费。

门不过，不打包。

## 后果

- 代码路径更长（多两个内部文件），但职责单一，单测可直接打策略层。
- 首字失败切换最多晚 1 秒（watchdog 从 250ms 放宽到 1s），换来空闲时更低的 CPU。
- 流式回复不再因每个 delta 重排计时器，4GB 机器上的主线程抖动显著下降。
- 旧配置无损迁移；旧候选字段 只作为迁移源键存在，运行时不再读取。
