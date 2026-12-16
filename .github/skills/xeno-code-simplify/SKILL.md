---
name: xeno-code-simplify
description: 为 cc-miyu/xeno 提出可落地的代码精简与优化方案；用 jscpd、SonarJS 复杂度、tsc、ruff、vulture、jscodeshift/ast-grep 找重复、死代码、冗余分支和可合并 helper。当用户要求精简代码、减少重复、降低复杂度、整理源码或提议优化时使用。只给方案和验证方式，不直接改源码，不修改测试或门禁预期。
---

# Xeno 代码精简优化

## 目标

找高收益、低行为风险的源码精简机会，不堆砌风格建议，也不用“短”换安全或可读性。

## 先读

- `qa/README.md`、`qa/eslint.config.mjs`、`qa/check.mjs`
- `tools/gates.mjs`、`tools/contracts.mjs`、`tools/audit.mjs`
- `contracts/quality.json`、`README.md`、`SECURITY.md`

## 工具分工

- **jscpd**：找重复代码块，优先合并为共享 helper，先确认差异不是业务分支。
- **eslint + sonarjs**：找认知复杂度高、重复分支、嵌套赋值、可折叠 if；不为了消警告拆出更多中间层。
- **eslint + no-unsanitized**：标出不可为了精简触碰的安全写法。
- **tsc --checkJs**：找可删除的无用判断与类型冗余；区分 JSDoc 推断噪声和真缺陷。
- **ruff**：Python 的 `F401/F841/UP/SIM` 等可自动修复项。
- **vulture**：Python 未使用函数/类/变量；高置信度才建议删除。
- **jscodeshift / ast-grep**：只提出可批量 codemod 的模式与替换形状，不实际批量改写。
- **Knip**：4GB 机器上曾因 `oxc-parser` 内存崩溃，不作为默认执行工具；必要时用 ESLint/仓库可达性门禁替代。

## 约束

- 保持现有安全边界：`file:` 隔离、DNS 守卫、重定向拦截、权限确认、错误语义、Worker 边界都不能削弱。
- 不删除没有把握是死代码的导出；动态引用、测试/脚本入口、契约扫描路径先用 grep 和 gates 可达性确认。
- 不修改测试脚本、`contracts/quality.json` 预期、门禁或 `.gate-baseline.json` 来减少代码量。
- 只提方案；除非用户明确要求实施，否则不要直接编辑源码。

## 输出格式

按 P1/P2/P3 分组，每条给：

1. 位置：`文件:行号`
2. 证据：工具规则或复现（例如 jscpd 重复片段、Sonar 复杂度项、ruff 规则号）
3. 当前问题：为什么冗余或难维护
4. 精简方案：具体合并/删除/抽取/改写方式，必要时给 AST codemod 模式
5. 行为风险：低/中/高，是否可能影响扩展权限、错误码、用户确认或页面行为
6. 验证命令：至少包含 `npm test`、`node tools/gates.mjs`、`node tools/contracts.mjs`、`node tools/audit.mjs`

同类重复模式合并为一条，优先给“高收益、低风险、可直接落地”的方案；不确定行为等价的标“需人工确认”。
