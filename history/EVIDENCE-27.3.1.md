# 证据 · Xeno 27.3.1

## 1. 思考块分步状态（jsdom）

`node qa/test-think.mjs` 全过：

```
✓ 开头标题是思考中
✓ 工具开跑后标题改执行中
✓ 回执到了标题改等下一步
✓ 工具 chip 正常落好了
✓ 下一步思考标题回到思考中
✓ 两步思考分段保存
✓ 失败回执标题说明没成功
✓ 收尾成功
✓ 收尾折出思考块
✓ 收尾保留全部步骤的思考而不是只剩最后一步
✓ reset 清空思考正文
✓ reset 标题回到思考中
✓ 协议提示词禁止回执后再 read 复读
✓ 完整系统提示词带同样约束
✓ 框里留字的提交回执不再催着 read
✓ 框清空的提交回执直接确认已发出
```

## 2. 全量回归

- `node qa/test-{keys,score,collect,fire,command,handle,label,local,switch,wait}.mjs`：全部退出码 0（command 49 条快照逐字一致）。
- `node qa/gate-check.mjs`：闸门回归 10 项全过。
- `node tools/gates.mjs`：39 组构建期检查全过。
- 真机 Firefox 未在本轮验证：本次是 UI 事件渲染与提示词/文案改动，jsdom 覆盖了事件顺序与 DOM 文案；模型是否真的少读一遍需真机观察。
