# ADR 0004：契约 JSON 是唯一事实来源

## 背景

命令语法、总线信封、中转路由、配置字段分散在 JS 与 Python 里，改一处忘一处是最常见的回归来源。

## 决定

`contracts/bus.json`、`relay.json`、`commands.json`、`config.json` 定义形状与样例；JS 直接 import，Python 从同一目录读取；测试分别跑同一批 fixtures。

## 后果

- 配置清洗由字段规则表驱动，新增字段不改代码。
- 命令样例既是文档又是测试；Python CLI 在发请求前先按契约校验，坏命令不出本机。
