# ADR 0001：浏览器壳用 JS，本机运行时用 Python

## 背景

用户要求“直接用 Python 做”。但 Firefox WebExtension 的 API（tabs、runtime、sidebar_action、content script）只在 JS 里存在，MV2 的 manifest 也只能加载 JS；Python 无法充当扩展运行时。

## 决定

- 扩展壳保持 JS，但只做浏览器能力与编排，业务逻辑分层下沉。
- 所有本机能力（中转、命令行、部署、体检、打包校验）用 Python 包 `miyu` 实现，不再把脚本塞进安装器的三引号字符串。
- 两侧共享 `contracts/*.json`，用 fixtures 做跨语言一致性测试。

## 后果

- Python 与 JS 各有一份解析实现，但被同一批样例约束，漂移会直接测试失败。
- 安装器变成“下载 → 校验 → 解包 → 调用 miyu install”，可测试、可回滚。
