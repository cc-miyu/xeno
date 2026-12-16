# qa —— 第三方验证（自写测试已于 2026-12-14 全部移除）

判据全部来自开源工具，本项目不自写任何断言。一条命令：

    node qa/check.mjs          # 人读
    node qa/check.mjs --json   # 机读
    node qa/check.mjs --strict # 有不过就退出码 1

## 八把尺子

| # | 工具 | 维护方 | 查什么 | 当前 |
|---|---|---|---|---|
| 1 | `web-ext lint` | Mozilla 官方 | manifest / API / CSP / 不安全赋值 | 0 错 · 7 警 |
| 2 | `eslint` + `sonarjs` | SonarSource | 认知复杂度、重复分支、无效比较 | 98 处（复杂度） |
| 3 | `eslint` + `no-unsanitized` | Mozilla 维护 | innerHTML / eval 注入模式 | 6 错 · 40 警 |
| 4 | `tsc` (checkJs) | 微软 | 类型推断、空值、未声明全局 | 123 条 · 真缺陷 4 |
| 5 | `jscpd` | 社区 | 重复代码克隆 | 0.21%（目标 <1%） |
| 6 | `madge` | 社区 | 循环依赖 | 0 |
| 7 | `ruff` | Astral | Python 静态检查 | 51 条 |
| 8 | `service-manifest.mjs` | 本项目 | 契约与源码一致性（纯比对，非断言框架） | 17 服务 · 0 问题 |

`knip`（死导出）在 4GB 机器上会因 oxc-parser 分配 ArrayBuffer 失败而崩溃，本机跳过。

## 依赖

工具装在外部目录，`qa/node_modules` 是该目录的符号链接：

    /home/user/work/qa-tools/node_modules  ←  qa/node_modules

迁移到新机器时重装：

    npm i -D eslint@9 eslint-plugin-sonarjs eslint-plugin-no-unsanitized \
             eslint-plugin-promise globals typescript jscpd madge web-ext

## 判读

- `web-ext lint` 的 `UNSAFE_VAR_ASSIGNMENT` 目前全是拼内部常量（SVG 图标、静态模板），
  不是真注入；但模式一旦接到用户输入就会炸，属于必须守住的写法红线。
- `tsc` 的 `TS2339`（86 条）是 JSDoc 缺类型导致的推断噪声，不是缺陷；
  真缺陷集中在 `TS2531/2532`（空值）与 `TS2345`（参数类型），当前 4 条。
- `sonarjs/cognitive-complexity` 上限 15 是 Sonar 默认阈值。当前最重的是
  `lib/control/command.js:48` 复杂度 69、`transport.gateway/impl/call.js:21` 复杂度 66。
  拆分这些函数会改变包体字节，动手前必须先备足 530KB 预算。
- `jscpd` 0.21% 远低于 1% 目标，重复代码不是问题。
