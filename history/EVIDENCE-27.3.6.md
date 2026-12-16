# 证据 · Xeno / Miyu 27.3.6

- 执行环境：Linux 云主机，仓库 `/home/user/work/miyu-sim`，分支 `master`。
- 本版只有一组改动：页面层编号/指纹表的内存行为。

## 症状与定位

- 用户症状：低配机（Celeron G3900 / 4GB / CachyOS / Firefox 开发者版）使用中“CPU 没红，内存红”。
- 静态审计排除了这些常被怀疑的点（均有界，未改）：`panel-state` 的 `MAX_ITEMS`（低配 24 / 标准 48）与 `THINK_MAX`（60000 / 200000 字符）、`history` 的 `HISTORY_CHARS=24000` / `MAX_ROWS=512`、`prepare.js` 的 `prepareMemo`（WeakMap，64 条封顶）、`capture.js` 的 `shots`（上限 4，`SHOT_MAX=12MB`）、`warm.js` 的 `WARM_MAX=32` / `WARM_TTL=60000`、`worker/remote.js` 的 `pending`（30s 超时清理）、`relay.client` 的 `activePlans`（stop 时清）、页面侧 `hub.js`（无队列、无累积，热观察仅在存在订阅者时挂载）。
- 命中：`dom-index.js` 的 `FP` 只增不删。`BY_ID` 在 renumber 时淘汰断连元素，`FP` 里对应键与指纹字符串不删；`nextId` 只增，编号永不复用（这是安全特性，保留）。

## 测量合同

- 受控条件：Chromium `/usr/local/bin/chromium`，Playwright `qa/node_modules/playwright`；同一台机、同一脚本、同一页面构造（200 卡 × 8 可交互 ≈ 1600 元素）；每轮「整块替换卡片 + 3 次 `read --compact`」，每轮采样前 `HeapProfiler.collectGarbage`，指标为 `Runtime.getHeapUsage`。
- 版本身份：修复前 27.3.5 `page.bundle.js`（48.3KB），修复后 27.3.6（48.5KB）。比较轴只有页面层这两个文件。
- 原始样本（修复前，`/tmp/heap-probe.mjs`，见 27.3.5 阶段记录）：boot 1.30MB → 第 8/16/24/32/40 轮 +0.27/+0.34/+0.39/+0.50/+0.55MB，`deltaMB` +0.54。
- 原始样本（修复后，`/tmp/heap-after.json`）：

```text
bootMB 1.3
round  1  mb 1.40  delta 0.10
round  8  mb 1.51  delta 0.20
round 16  mb 1.51  delta 0.21
round 24  mb 1.50  delta 0.20
round 32  mb 1.50  delta 0.20
round 40  mb 1.51  delta 0.21
```

- 判定：修复前 8→40 轮单调上升；修复后 8→40 轮持平，斜率≈0。剩余 +0.2MB 是进入稳定态的一次性占用，不是逐轮累加。

## 每页常驻（未改，作为背景）

- `PAGES=12 CARDS=300`（约 9000 节点/页），按 `playwright_chromiumdev_profile` 进程过滤 RSS：基线 637MB / 仅注入 659MB / 注入并 read 669MB → 注入 1.8MB/页，read +0.8MB/页。
- 说明：这一项是“当前页索引 + 注入脚本”的固有成本。本次没有为压数字去改它；任何后续压缩都需要单独的单变量 A/B。

## 被推翻的假设（留档，避免重复试）

- 假设“BY_ID 强引用让 SPA 旧 DOM 无法回收”：`Memory.getDOMCounters` 实测整块换页后 nodes 30551 → 561，旧节点确实释放了。不成立。真正的问题只是 `FP` 里那串指纹字符串。

## 实测输出

```text
$ node qa/test-dom-index.mjs
✓ 同一页反复 renumber：指纹数量 == 编号数量
✓ 换 6 次块后编号表不膨胀
✓ 换 6 次块后指纹表不膨胀
✓ 换址后旧编号全部作废
✓ 换址后新编号从更大的号段开始（不复用）
✓ 换址后指纹表与编号表一致
✓ 只改 hash 时编号保持
✓ 换址后旧编号必须失效并提示重新 read
全过

$ npm test
QA 回归：18 / 18 个脚本通过
```
