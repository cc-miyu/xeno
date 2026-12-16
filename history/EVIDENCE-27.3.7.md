# 证据 · Xeno / Miyu 27.3.7

- 执行环境：Linux 云主机，仓库 `/home/user/work/miyu-sim`，分支 `master`。
- 基线：`f7ad08d`（27.3.6），`git status --porcelain` 0 行；基线 `npm test` 18/18；`.gate-baseline.json` lines=18715。
- 本版只有一组改动：`agent.loop` 控制层的无进展判定读取页面层回执。

## 根因与定位

- 文件:行号（修前）：`src/services/agent.loop/impl/control/call.js:37` `const repeat = task.lastFp === fp ? task.repeatStreak + 1 : 0;`
- 页面层 `src/services/browser.page/impl/diff.js` 输出「【变化】观察窗 Nms 内未检出（…）」；但 `grep -rn 未检出 src` 除 diff.js 本身外 0 处，控制层没有消费它。
- 只读探针 `/tmp/audit-probe.mjs`（import `src/services/agent.loop/impl/control.js`，不改仓库）修复前输出：
  - ① 同参数连点两次：第二次 `repeat:1 / level:3 / issues:['action']`（原来已覆盖）。
  - ② 点→read→点→read→点，5 次页面都没变：5 次全 `repeat:0 / level:0 / issues:[]`，`repeatStreak=0 failStreak=0 reflections=0`。
  - ③ 每次换候选点 4 次、页面都没变：4 次全 `repeat:0 / level:0`，反思 0 条。
- 影响：act 路线预算 maxSteps 10 / maxCalls 20 / maxMs 180000 内，模型交替 read 或换候选时反复点击都不触发 level 3 反思与回滚，最后以「跑了 N 步还没收尾」结束。

## 修复后实测

```text
$ node /tmp/audit-probe.mjs
① 连续两次同参数、页面都没变：
{ repeat: 0, level: 0, issues: [] }
{ repeat: 1, level: 3, issues: [ 'action' ] }
repeatStreak=1 failStreak=0

② 点一下 → read 一下 → 再点一下，每次页面都没变：
5 次均为 { repeat: 0, level: 3, issues: [ 'action' ] }
（注：探针未在 ① 与 ② 之间重置 quietStreak，② 首条即 level 3 是 ① 累计了 2 次 quiet 所致；独立场景见 qa/test-progress.mjs「交替 read 不再清零 quietStreak」）

③ 每次换一个候选、页面都没变：
4 次均为 { repeat: 0, level: 3, issues: [ 'action' ] }
```

```text
$ node qa/test-progress.mjs
✓ 有变化回执 → change
✓ 未检出回执 → quiet
✓ read 正文（无【变化】）不参与
✓ 交替 read 不再清零 quietStreak
✓ 第二次无变化动作即出 level 3 反思
✓ 反思写明页面没有变化
✓ 第三次仍是 level 3
✓ 换参数也能累计 quietStreak
✓ 换参数原地打转给出 level 3
✓ 有变化回执清零 quietStreak
✓ 正常推进不报无进展
✓ 一次无变化还不回滚
✓ 两次无变化触发回滚
✓ 回滚后消息回到稳定点
✓ 回滚后 quietStreak 清零
✓ 同一轮只回滚一次
✓ 失败路径照旧回滚
✓ 同参数重复仍出 repeat 提示

全过
```

## 门禁与回归（修后、升版 27.3.7 后）

- `npm test` → `QA 回归：19 / 19 个脚本通过`，exit 0；`qa/gate-check.mjs` 10 项全过。
- `node tools/build.mjs` → `✓ 版本 27.3.7 · bg.bundle.js 232.8KB · page.bundle.js 48.5KB · app.bundle.js 102.6KB · net.worker.js 18.5KB`，exit 0。
- `node tools/contracts.mjs` → `"passed": 13, "fails": []`，exit 0。
- `node tools/gates.mjs` → `全过：39 组构建期检查`，exit 0。
- `node tools/audit.mjs` → `"fails":[]`，exit 0。
- `git diff --stat`（源码，修前）：4 files changed, 28 insertions(+), 5 deletions(-)；`.gate-baseline.json` 由 gates 自动从 18715 记到 18738（净 +23 行，远低于单次上限 150）。
- 未改任何既有测试脚本、门禁阈值、契约判定、安全策略；新增的 `qa/test-progress.mjs` 是追加回归。

## 未验证 / 环境缺失

- 真 Firefox 开发者版装 XPI 的端到端回执：本机无 Firefox 且用户真机（CachyOS / 4GB）不可达 → ENV_MISSING / UNVERIFIED。
- 审计里 P1-2（`screen.vision/impl/vision/capture.js` `SHOT_MAX=12MB` × shots 上限 4 的理论 48MB 峰值）未在真机取证，UNVERIFIED。
- P2 两条（`loop/protocol.js:14-19` looksClaimed 正则；`transport.gateway/impl/warm.js:19-20` WARM_MAX=32）本版未动。