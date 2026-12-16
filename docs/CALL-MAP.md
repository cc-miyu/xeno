# Miyu 26.0.7 主调用链

这张图只回答一个问题：**从用户点发送，到本机老链路拿到响应，中间每一层各自负责什么。**
改调用链之前先在这里定位，不要在某一层里猜另一层的语义。

| # | 入口 | 这一层只负责 | 不该做什么 |
|---|---|---|---|
| 1 | `src/entries/background/handlers-chat.js` | 接收面板 `chat`，补 `turnId`，把流事件转回面板 | 不解析模型协议，不碰本机 HTTP |
| 2 | `src/services/session.turn/index.js` | 一轮会话的所有权、`live` 表、停止/收尾 | 不拼 prompt，不选模型 |
| 3 | `src/services/agent.loop/impl/loop/talk.js` | 主循环：历史、工具、重试、上下文 | 不发 HTTP，不做 UI |
| 4 | `.../loop/talk-context.js` | 建本轮上下文、预算、工具清单 | 不执行工具，不改会话所有权 |
| 5 | `.../loop/talk-turn.js` | 单轮编排：调度、工具回合、终态 | 不直接调 provider |
| 6 | `.../loop/stream.js` | 把调度结果转成 delta / think / tool 事件 | 不选线路，不做重试 |
| 7 | `src/services/agent.scheduler/impl/lanes.js` | 候选赛跑、对冲、取消、首字预算 | 不解析 SSE，不拼历史 |
| 8 | `src/services/transport.gateway/impl/call.js` | 统一网关：本机 `oc` 直接 `legacyRun`，云端走 `once` | 不读页面，不做工具分派 |
| 9 | `.../transport.gateway/impl/legacy.js` | 本机旧链路：session/prompt/event/SSE | 不碰云端 `/chat/completions` |

## 两条硬边界

- `session.turn` 只拥有“这一轮还能不能继续”；它不拥有模型能力，也不拥有页面。
- `transport.gateway` 只拥有“这次请求走哪条线路、怎么收流”；它不拥有这一轮的用户意图。

## 为什么不再合并

这 9 层不是为了好看。每一层都有独立的失败语义：会话忙、调度取消、线路降级、SSE 断流、工具确认。
把它们压成两三层，短期少几个文件，长期会把“谁该在失败时收尾”重新搅成一团。
