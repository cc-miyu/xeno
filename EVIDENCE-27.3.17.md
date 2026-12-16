# 证据 · 27.3.17（热路径性能优化）

- 基线：`ac6eb69`（27.3.16），改动前工作区干净。
- 环境：Node v22.23.4 / x64；Firefox 开发者版 + Intel HD610 真机未验收（ENV_MISSING）。
- 方法：旧版从 `ac6eb69` 临时 worktree 运行，与新版交替顺序跑 4 轮取中位数；Node 微基准不等同于 Firefox + HD610 真机。

## 基准结果（4 轮交替 A/B）

- `html.textFromHtml.900rows`：1617.9 → 1197.5µs（-26.0%）
- `page.readCompact.1400rows`：2070.3 → 1734.3µs（-16.2%）
- `lib.tools.canonical.catalog`：9.3 → 2.0µs（-78.4%）
- `host.facade` 2,000,000 次：1,422,620 → 1,594,968 ops/s（+12.1%）
- 命令行 `candidates` 90,000 次：413.59 → 42.83ms（4.595 → 0.476µs/次，约 9.7 倍）
- 未改路径对照：`page.waitText.immediate.1400rows` 545.1 → 548.7µs（+0.6%）；`tool.executor.sharedTurn` 10.7 → 10.7µs（+0.5%），说明测量底噪约 1%。

## 等价性验证

- HTML/清理差分：`fuzz-html.mjs` 通过（10,000 组 `textFromHtml`/`linksFromHtml` 随机差分）；`fuzz-clean.mjs` 通过（20,000 组 `cleanText` 随机差分），输出与旧实现一致。
- 命令解析：`qa/test-command.mjs` 49 条命令快照一致；`qa/test-guard-failclosed.mjs`、`qa/test-review.mjs` 通过。
- GPU mock：连续处理两张图只调用 1 次 `createTexture`、0 次 `deleteTexture`、0 次 `finish`、2 次 draw；`createTexture` 返回 null 时回退路径为 `2d`。
- 回退的实验：流解析字符扫描、合帧定时器调整、内核端口零参包装、`checkRisk` 同步化因无稳定 A/B 收益、语义风险或违反源码契约而回退。

## 验证记录

- `npm test`：28/28 脚本通过。
- `node tools/gates.mjs`：39 组构建期检查全过。
- `node tools/contracts.mjs`：13/13 通过。
- `npm run build`：成功（bg 233.2KB / page 49.5KB / app 102.6KB）。
- `git diff --check`：干净。
- 未完成：`tools/release-check.mjs` 因缺少 `MIYU_RUNTIME_URL` / `MIYU_XPI_URL` 环境变量退出；`qa/check.mjs --strict` 仍有仓库现存第三方告警（Sonar/tsc/ruff）；`bench:control`、`bench:routing` 仍引用旧的已删除 intent 导出。