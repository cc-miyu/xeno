# ADR 0005：预算必须真中断，而不是“等它自己完”

## 背景

早期实现把超时写成 `Promise.race([work, sleep])`，输掉的一方仍占着连接与定时器；串行探测还让首字平白多等 1.2 秒。

## 决定

- 每个 turn/step 都有 AbortController；超时即 abort，在途 fetch 与页面消息一起断。
- 工具声明 `expectMs/hardMs`，执行器用 `runner.run` 包住；模型请求用 `requestMs`，首字另设 `firstByteMs`。
- 所有一次性定时器可撤销，测试结束必须 `pendingTimers() === 0`。

## 后果

- 失败会立刻变成可读错误，不会拖着整轮。
- 测试可以断言“没有漏网的定时器”，避免资源泄漏回归。
