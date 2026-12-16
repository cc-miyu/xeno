# qa —— 第三方验证与行为回归

## 行为回归测试（不依赖外部 QA 工具链）

`npm test` 会依次运行 `qa/test-*.mjs` 与 `qa/gate-check.mjs`：

    npm test
    node qa/test-net.mjs       # 单跑某个回归脚本

当前脚本覆盖：内网/重定向/DNS 防护、file: 本地文件隔离、回退模型 ID、剪贴板确认、标签同轮复用、命令快照、页面收集/标签/等待/动作、模型换线与多号、思考块/提示词、工具风险闸门。

## 第三方验证（需要外部工具链）

    node qa/check.mjs          # 人读
    node qa/check.mjs --json   # 机读
    node qa/check.mjs --strict # 必需工具/配置缺失、解析失败或检查有不过都退出码 1

## 八把尺子

| # | 工具 | 维护方 | 查什么 | 当前（以实际输出为准） |
|---|---|---|---|---|
| 1 | `web-ext lint` | Mozilla 官方 | manifest / API / CSP / 不安全赋值 | 错误 0 |
| 2 | `eslint` + `sonarjs` | SonarSource | 认知复杂度、重复分支、无效比较 | 存量复杂度告警未清零 |
| 3 | `eslint` + `no-unsanitized` | Mozilla 维护 | innerHTML / eval 注入模式 | 存量 6 错误待清理 |
| 4 | `tsc` (checkJs) | 微软 | 类型推断、空值、未声明全局 | 有 JSDoc 推断噪声，真缺陷数见输出 |
| 5 | `jscpd` | 社区 | 重复代码克隆 | 目标 <1% |
| 6 | `madge` | 社区 | 循环依赖 | 0 |
| 7 | `ruff` | Astral | Python 静态检查 | 存量告警未清零 |
| 8 | `service-manifest.mjs` | 本项目 | 契约与源码一致性（纯比对，非断言框架） | 17 服务 · 0 问题 |

`knip`（死导出）在 4GB 机器上会因 oxc-parser 分配 ArrayBuffer 失败而崩溃，本机跳过。

`--strict` 下，dist 未构建、web-ext/Sonar/安全规则/tsc/jscpd/madge 缺失或输出解析失败都算失败；ruff 未安装可以跳过，但已安装时发现的告警算失败。

## 依赖

工具装在外部目录，`qa/node_modules` 是该目录的符号链接（源码包/git 快照不包含它）：

    /home/user/work/qa-tools/node_modules  ←  qa/node_modules

可用 `MIYU_QA_TOOLS=/path/to/qa-tools` 覆盖目录。迁移到新机器时重装：

    npm i -D eslint@9 eslint-plugin-sonarjs eslint-plugin-no-unsanitized \
             eslint-plugin-promise globals typescript jscpd madge web-ext

## 判读

- `web-ext lint` 的 `UNSAFE_VAR_ASSIGNMENT` 目前全是拼内部常量（SVG 图标、静态模板），不是真注入；但模式一旦接到用户输入就会炸，属于必须守住的写法红线。
- `tsc` 的 `TS2339` 是 JSDoc 缺类型导致的推断噪声，不是缺陷；真缺陷集中在空值/参数类型。
- `sonarjs/cognitive-complexity`、`no-unsanitized`、`ruff` 的存量项会在 `--strict` 下失败；行为回归与发布门禁不会吞错，需要逐项清理而不是放宽规则。
