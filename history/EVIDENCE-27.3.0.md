# 证据 · Xeno 27.3.0

本轮验证环境：Linux 云主机（Node 22.23.4 / jsdom）。真机 Firefox 不是本轮改动的验证面：
删除 eval 与事件网络均为页面层逻辑，先在 jsdom 下按真实契约测完；真机回归留待下一次装包实测。

## 1. 事件网络（#86）

新增 `qa/test-wait.mjs`（8 组 26 项，`node qa/test-wait.mjs` 全过）：

```
✓ 订 class 的收到 class 变化
✓ 订 aria-expanded 的收不到 class 变化
✓ 订 aria-expanded 的收到它
✓ 全部退订后订阅者为 0
✓ 抛错的订阅者走自己的 onError
✓ 别的订阅者不受影响
✓ 三个订阅者同时在用 2 个 observer（热 + 属性）
✓ 属性的并集变化时只重建那一个属性观察者
✓ 退完 observer 全断开、订阅者为 0
✓ 等到了文字
✓ DOM 一变立刻判（<150ms，旧实现固定节流 200ms）
✓ 结束后订阅已退掉
✓ 等到了选择器
✓ 超时报 E_TIMEOUT
✓ 超时后订阅已退掉
✓ 取消当场收口 E_CANCEL
✓ 没收口要等的超时（<300ms）
✓ 收口后订阅与取消监听都清干净
✓ diff 收到 aria-expanded → 展开了
✓ diff 收到新增节点 → 增：已提交
✓ diff 收到输入框取值变化
✓ diff 收尾后订阅已退掉
✓ wait 挂着时 hub 有 1 个订阅者
✓ diff 回执照常出
✓ 同一个变化也叫醒了 wait
✓ 两者收尾后订阅为 0
```

## 2. 删除 browser_eval

- `src/services/browser.page/impl/eval.js` 已删；`src` 内已无 `browser_eval`、`evalIn`、页面 `eval` op。
- `qa/gate-check.mjs` 新增守卫：`TOOLS.browser_eval === undefined`；原“eval 外发必须问”改为“读 cookie 必须问”。闸门回归 10 项全过。
- `node qa/test-command.mjs`：全过：49 条命令与快照逐字一致（删去 eval 的 2 条快照）。
- `node tools/gates.mjs`：命令契约与工具表一致（53 条样例，18 条候选提示 → 删 eval 后仍逐条对齐；候选提示按本轮工具表计算）。

## 3. 同语义合并

由 `gates.mjs` 结构门禁与上述单测覆盖：

- `collected` / `handle` / `fire` / `label` / `score` 全过。
- `tools/gates.mjs` 单文件 ≤ 300 行、函数 ≤ 120 行全部通过（`installPageAgent` 抽出 `makePageAct` 后回落）。

## 4. 特权版安装脚本（install --privileged）

临时 HOME 实测（`python/miyu/deploy.py`，伪 profile）：

```
装好了：
  · Firefox 配置 1 个：p1
  · 扩展写入 1 份（204090 字节）
  ...
特权版（isTrusted 可信事件）：
  · user.js 追加了 extensions.experiments.enabled、xpinstall.signatures.required · <profile>/user.js
  · 重启 Firefox 后，侧栏回执里出现「可信事件」才算生效；仍是「合成（…）」说明这份 Firefox 没加载特权层。
```

第二次运行 `added: [[]]`（幂等）。

**未验证假设（必须标注）**：官方 Firefox 开发者版能否加载 `dist-priv` 尚未在真机实测；
Playwright 那份 Firefox 151 已实测 `EXPERIMENTS_ENABLED=false` 装不上，属于构建类型问题，不是本脚本能绕过的。

## 5. 构建与门禁

- `node tools/build.mjs`：bg 226.3KB · page 48.3KB · app 102.0KB · net.worker 16.8KB（27.2.6 为 225.8 / 48.3 / 102.0 / 16.8）
- `node tools/build.mjs --privileged`：`dist-priv` 27.3.0（带 experiment_apis）
- `node tools/gates.mjs`：39 组全过