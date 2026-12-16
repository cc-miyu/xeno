# 0007 UI 在最上层，业务在下面串成一条链

## 背景

9.x 的面板直接建 bus、直接读 domain 配置，流式渲染还是一 token 一个 span。UI 既当显示层，又当半个业务层。

## 决定

- `ui/facade.js` 是 UI 唯一出口：`connect(port)` 返回 `request/on/close`，`delay` 管 UI 自己的短暂计时。
- `ui` 层静态门只允许依赖 `kernel` 与 `ui`；导入 `domain/transport/agent` 直接失败。
- 面板只发 `state/chat/save/stop` 意图，只收 `delta/think/tool/reset/switch/done/fail` 视图事件。
- 设置抽屉不读配置文件，等待档位由后台 `state` 带上来。
- 所有业务步骤在后台串成：`loop → race → gateway → sse|local → executor → tabs/net`。
- 流式渲染：后台 16ms 合流，面板每帧一次 `appendData`；没有逐字符 span，没有 `animationend` 合并。

## 结果

- UI 不再参与调度判断，不会在 token 路径上做布局读写。
- 面板每帧最多一次 DOM 写入、一次滚动写；长回答不会因为 span 数量爆炸而掉帧。
