# Miyu 27.3.7

这一版修「原地打转看不见」：模型反复操作页面但页面没变时，不再只靠紧邻两次参数指纹相同来判重复，而是把页面层回执里已经写明的「【变化】…未检出」纳入无进展判定。没有改权限、没有放宽门禁、没有动既有测试的判定。

## 1. 无进展判定读页面层回执（根因）

- 页面层 `src/services/browser.page/impl/diff.js` 已经给带观测窗的动作写回执：「【变化】观察窗 Nms 内未检出（…）」或「【变化】URL → …」。但 `src/services/agent.loop/impl/control/call.js` 的重复判定只认 `task.lastFp === fp`（紧邻一次调用参数指纹相同）：点 → read → 点 → read 时 `lastFp` 被 read 顶掉；每次换一个候选点时指纹本来就不同。两种原地打转都不涨 `repeatStreak`，反思与回滚都不触发。
- 实测（只读探针 `/tmp/audit-probe.mjs`，5 次点击、每次回执都是「未检出」）：修复前 5 次全是 repeat 0 / level 0 / issues 空；修复后从第 2 次起出 level 3 的 action 反思，文案「连续 N 次动作页面没有变化；先换路径，不要原地重试」。

## 2. 改动（只动 agent.loop/impl/control 四个文件）

- `control/call.js`：新增 `progressOf(text)`——回执没有「【变化】」返回 `""`（read/wait 等不报变化的工具不参与）；含「【变化】观察窗 」返回 `"quiet"`；其它带「【变化】」返回 `"change"`。`acceptCall` 里 quiet 累加 `task.quietStreak`，change 清零，`""` 不动计数。
- `control/task.js`：`createTask` 增 `quietStreak: 0`；`rollback` 仅在 `failStreak < 2 && quietStreak < 2` 时不回滚（连续失败或连续两次无变化都回滚到稳定点）；回滚后 `quietStreak` 清零。
- `control/reflect.js`：`actionOk` 增 `quiet < 2`；不满足时 `level = 3`，文案「连续 N 次动作页面没有变化」；`rollbackNote` 从「不要重放刚失败的动作」改为「不要重放刚才的动作」（回滚不再只因失败触发）。
- `control/audit.js`：report 增 `quietStreak`。

## 3. 回归

- 新增 `qa/test-progress.mjs`（18 项）：`progressOf` 三态；点→read→点 交替时 `quietStreak` 不被清零；换候选仍累计并出 level 3；有「变化」回执清零；两次无变化触发回滚、消息回到稳定点且只回滚一次；连续两次失败仍回滚；同参数重复提示不变。
- `npm test` 19 / 19 通过（含 `qa/gate-check.mjs`）；`node tools/contracts.mjs` 13/13；`node tools/gates.mjs` 39 组全过；`node tools/audit.mjs` 0 fail。

## 4. 未验证 / 留待

- 真 Firefox 开发者版装 XPI 实测：本执行环境没有 Firefox 与用户真机（ENV_MISSING / UNVERIFIED），本版只在 Node 回归与 jsdom 链路上验证。
- 审计清单里的 P1-2（`capture.js` 单张 12MB × 4 张的理论峰值）与两条 P2 本版未动，属后续轮次。