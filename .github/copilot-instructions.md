# Copilot 仓库指令 · cc-miyu/xeno

本仓库是 Firefox 扩展 Xeno（历史名 Miyu），当前版本 27.3.4，逻辑微内核 + 20 个运行时服务 + `net.fetch` Worker 隔离。

## 先加载技能

处理代码审查、质量审计、精简优化、安全或发布验证时，优先读取并使用：

- `.github/skills/xeno-quality-review/SKILL.md`：顶级开源工具组合审查
- `.github/skills/xeno-code-simplify/SKILL.md`：精简优化方案
- `.github/skills/xeno-security-guard/SKILL.md`：安全边界审查

## 硬性规则

- 默认只读审查：只输出位置、证据/复现、影响、优先级、修复建议；除非用户明确说“直接修”，不要改源码。
- 不得修改测试脚本、契约预期、门禁或 `.gate-baseline.json` 来让结果变绿；不得吞错或放宽规则。
- 必须保护安全边界：`file:` 隔离、重定向/DNS SSRF 守卫、`clipboardRead` 确认、无 `eval` 通道、权限审计一致。
- 报告必须区分“本次改动引入”和“存量问题”；工具没运行不能写成通过；没有真机 Firefox 证据的结论标注“需真机验证”。
- 验证命令：`npm test`、`node tools/build.mjs`、`node tools/gates.mjs`、`node tools/contracts.mjs`、`node tools/audit.mjs`、`node tools/repro.mjs`；外部第三方检查入口为 `node qa/check.mjs --json`（需要 QA 工具链）。
- 当前已知存量：`qa/check.mjs --strict` 的 ESLint/Sonar 告警与 `ruff check python/` 的 64 条存量告警尚未清零，必须如实报告，不伪装全绿。
