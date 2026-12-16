# Xeno 27.3.0

这一版把“页面变化”收成一个事件源，并砍掉与“模型只做指挥、插件自己看/找/做/证”相反的那条路：页面 eval。

## 1. 事件网络：一个观察者，多个订阅者各带 need

以前 wait 自带一个 MutationObserver 并按 200ms 固定节流重判整页，diff 又自带一个观察 body 的 MutationObserver。两处各自挂、各自过滤，同一页变化被两套观察者重复接。

现在 `browser.page/impl/hub.js` 是页面唯一的 MutationObserver 源：结构变化（childList/characterData）一条热通道；属性变化只观察所有订阅者点名需要的属性的并集，每个订阅者按自己的 `need.attrs` 过滤后只收到自己关心的记录。回调抛错只进它自己的 onError，订阅者之间不共享状态。

- `wait.js`：订阅 hub，DOM 一变当批重判，不再 200ms 轮询、不再固定节流；被别的动作打断时由取消通道当场叫醒并收口（`E_CANCEL`），不再等下一次 tick。
- `diff.js`：订阅 hub，只拿自己点名的 10 个属性与结构变化；不再自己 new MutationObserver。
- `content.js`：装配 hub；改动页面的动作到来时叫醒挂起的 wait。

## 2. 删除 browser_eval

`browser_eval` 让模型在页面里跑一段 JS，等于把找、决策、做、证又交回模型；和动作层“插件自己完成任务、模型只做指挥判断”的方向正相反。

- 删 `browser.page/impl/eval.js`；`content.js` 的 OP、BREAKS_WAIT、`__miyuPageAgent` 都不再挂 eval。
- 工具表 18 → 17；`tool.executor` 的 eval 映射、prompt 的 eval 提示句、registry/invoke/command 文案同步。
- 契约：`contracts/commands.json` 删 eval 动词与三条样例；`command-routes.json` 删 eval 路由；`intent-corpus.json` 删两条 eval 用例；`qa/command.golden.json` 删两条快照。
- 门禁：`gates.mjs` 动态执行禁令不再给 content.js 开口子；`audit.mjs` 反向断言 browser.page 里不得出现动态执行；`qa/gate-check.mjs` 加“工具表里没有 eval”守卫。

## 3. 同语义合并

- `NON_RENDERED` 只留 read.js 一份，diff 摘变化文字共用；`SKIP_TEXT` 并入。
- `isSecretField` 只留 read.js 一份（并补齐 card/cvv/iban/account），query 的输入列表/属性掩码与 read 的 HTML 序列化共用。
- `isEditHost` / `isEditable` 只留 read.js 一份：dom-walk 的 pickable、actions-common 的 isBox、dom-index 的 editbox 用主机口径；press / setValue / field-watch / paste 用可编辑区域口径。
- `dom-target` 的“不可见但有同名”归因改用 pickable 判据，不再另写一套选择器。
- `boxNear` 删掉自拼的第二套候选池，只走 `dom.collect()`。
- `PAGE_ACT` 与 `OP` 的动作只登记一份：OP 从 PAGE_ACT 派生同名 op。

## 验证

- `node tools/build.mjs`：bg 225.8KB · page 48.2KB · app 102.0KB · net.worker 16.8KB
- `node tools/gates.mjs`：39 组全过
- 单测：keys 17 / score / collect / fire / command 49 / handle / label 9 / local 15 / switch 13，另新增 `qa/test-wait.mjs`
