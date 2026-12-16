# 读这份代码前必须知道的十条前提

这份文件存在的理由：代码里有若干处，光看那几行是读不懂的——必须先知道一个
"代码里没写全的事实"，才能判断它是对的还是漏的。这种地方就是黑盒。

这里把每条前提写出来。读代码遇到对应位置，先看这里。

---

## 1. `ctx.confirmed` 能绕过确认闸门，靠的是"面板页不可被网页嵌入"

位置：`services/tool.executor/impl/executor/guards.js` 的 `checkRisk`

`if (!v || !v.confirm || ctx.confirmed) return;` —— 只要 `ctx.confirmed` 为真，
危险动作直接放行，不问用户。

`ctx.confirmed` 只有两个来源：
- `entries/background/handlers-misc.js`：面板发来 `{op:"tool", args:{confirmed:true}}`
- `services/session.turn/index.js`：chat 请求里带 `confirmed`

两个来源都是"扩展自己的页面"，网页发不进来。依据：`manifest.json` **没有**
`externally_connectable`，也**没有** `web_accessible_resources`；MV2 下
`runtime.connect` 只有扩展自身页面能发。

**破坏它的方式**：给 manifest 加 `web_accessible_resources`，让网页能 iframe
加载 `sidebar.html`。那一瞬间，任何网站都能发 `tool` + `confirmed:true`，
等于关掉全部危险动作确认。

**所以**：加 WAR 之前，必须先删掉这条 `confirmed` 直通。

---

## 2. `browser_fetch` 能读本机与内网，这是功能不是洞

位置：`services/net.fetch/impl/net.js` 的 `fetchText` / `search` / `postJSON`

`url` 完全由调用方给，没有 host 白名单。它要读 `http://127.0.0.1:49375`
（本机 opencode）和本机 OCR 中转，也要读用户点开的外部网页——堵住内网就废了。

**代价**：模型可以读到本机/内网的任意 http 服务（含云元数据地址）。
内容会进请求体，走云端 provider 就是出本机。

**边界在哪**：入口是 `browser_fetch` 工具，走 executor 的 effect 闸门，
不是任意代码都能调。

---

## 3. 钥匙是明文存的，别假装它加密了

位置：`services/store.config/impl/config.js`

`key` / `zenKey` / `openrouterKey` / `ocKey` / `relayToken` 全部明文写进
`browser.storage.local`。扩展没有安全密钥存储，这是同类扩展的通行做法。

**但有一处刻意的防护**：`services/ui.shell/impl/panel-cache.js` 把面板启动缓存
写进页面 `localStorage` 时，走 `CFG_KEYS` / `POOL_KEYS` 白名单——**钥匙一个都不进**。
因为页面 localStorage 比扩展 storage 更容易被同源脚本摸到。

**结论**：要防钥匙泄漏，防线在"面板页不被 XSS"，不在存储层。UI 层 9 处
`innerHTML` 全是静态常量或清空，动态内容一律 `textContent`——这条防线是守住的。

---

## 4. relay 远程通道不传 `confirmed`，所以危险动作在那边一定被拒

位置：`services/relay.client/impl/relay/exec.js`

`executor.run(plan.p.name, plan.p.args, { turn: plan.turn })` —— ctx 里**只有 turn**，
没有 `confirmed`，也没有 `tabId` 注入。

于是危险动作会走到 `askConfirm`，而 relay 场景没有侧栏面板，
`entries/background-helpers.js` 的 `askConfirm` 在 `confirmBus === null` 时**直接拒绝**。

**结论**：远程通道不能绕过确认，是"从外部进来"这条路上最关键的 fail-closed。

---

## 5. `err.name` 必须留给 `MiyuError`，工具名放 `err.tool`

位置：`services/tool.executor/impl/executor/run.js`

`isMiyu(e)` 的判据是 `e.name === "MiyuError" && !!CODES[e.code]`。任何地方把
`err.name` 改成工具名，都会让下游 `isMiyu()` 全部失判，错误被 `coerce()` 重建一次
（code 还在，但多一层 cause 链）。

**约定**：工具名一律写 `err.tool`。`run.js` 里对 `E_PAGE_HUNG` 的包装已经这么做了。

---

## 6. URL 白名单有三档，不是漏网

位置：`lib/tools/definitions.js`

- `URL_PAGE` = `https?|about|file|data` —— `browser_act` 的 `new_tab`、`browser_tab` 的 `new`
- `URL_COOKIE` = `https?|file|about` —— 查 cookie 用（`data:` 没有稳定 origin，不查）
- `browser_open` 自己的 pattern 是 `https?` —— 只开网页

三档不同是**故意的**：能开本地 HTML 不等于能在那个页面上查 cookie。
读到这里别以为是三份声明打架。

---

## 7. 本机 OpenCode 走 legacy 文本协议，`caps` 只能是 `["chat"]`

位置：`services/model.catalog/impl/state-oc.js`

本机模型通过 `/session/.../message` 发纯文本 prompt，**不接受 `tools` 参数**。
所以它的 `caps` 必须是 `["chat"]`，不能声称支持工具——否则设置页会把它标成
"能调工具"，而且 `prepare.js` 会给系统提示注入工具说明，模型照着讲却调不动。

`prepare.js` 里的 `rt.kind !== "oc"` 是第二道保险，不是主判据。

---

## 8. 页面 agent 在 isolated world，网页摸不到

位置：`services/browser.page/impl/content.js`

`w.__miyuPageAgent` 挂在 content script 的 isolated world。网页的 main world
访问同一个 `window` 名字拿到的是 `undefined`——这是 Firefox content script
的隔离语义，不是靠代码隐藏。

`runtime.onMessage` 的监听器**不校验 sender**，因为 MV2 且没有
`externally_connectable`，网页根本投递不进来。

---

## 9. 非缓存工具一成功就 `cache.clear()`，是为了防串结果

位置：`agent.loop/impl/control/call.js`

缓存键是 `fingerprint(name, args, tabKey)`。`browser_act`、`browser_tab`
这类工具有副作用，而且页面状态会变——上一秒的 `read` 结果下一秒就不成立。

所以：可缓存工具（`read`/`query`/`clip.read` 等）成功才写缓存；
非缓存工具**无论成功失败都清空整个表**。清全表比清自己那条更简单，
也避免"残留的旧 key 在别的 tab 上命中"。

---

## 10. 四道闸门顺序是固定的，不能调

位置：`services/tool.executor/impl/executor/run.js`

```
validateArgs → checkRoute → checkEffect → checkRisk → doer
```

- `validateArgs` 先：参数不合法就不该进入路由判断
- `checkRoute`：工具是否在当前任务允许的集合里
- `checkEffect`：当前模式（chat/inspect/act/research）是否允许这个 effect
- `checkRisk`：是否需要用户确认
- 最后才执行

**调换任何两道的顺序都会改变安全语义**：比如把 `checkRisk` 提到 `checkEffect`
前面，用户会先被问一次"要不要改页面"，然后才被告知"这个模式不能改页面"。

---

## 附：怎么用这份文件

1. 读代码时遇到和本文冲突的地方 → **以代码为准，然后回来改这份文件**
2. 要加新功能时，先看有没有踩到这十条里的任何一条
3. 交付/审阅时，这十条就是"能不能读懂"的最小验收面
