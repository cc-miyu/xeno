import { S } from "../index.js";
import { dict } from "../../core/table.js";
import actions from "../../../contracts/actions.json" with { type: "json" };

const ACTIONS = [...actions.page, ...actions.tabs];
const DATA_ACTIONS = Object.freeze({
  downloads: ["list", "search", "start", "cancel", "erase", "open"],
  history: ["list", "search", "remove", "clear"],
  bookmarks: ["list", "search", "add", "remove"],
});

// 参数前置条件只有一种形状：某条件成立就拦下这次调用，附一句人话。
// 各工具的 risk 里原来都手写 { block: "E_TOOL_ARGS", text } 再 return，一条三行；
// 现在一条一行，串起来用 ||，前面命中谁就报谁。
const need = (miss, text) => (miss ? { block: "E_TOOL_ARGS", text } : null);
// 安全拦截与参数校验形状相同，语义相反：参数错了该改参数重发，
// 被策略拦下则不许换参数重试——报成 E_TOOL_ARGS 等于教模型绕过。
const blocked = (miss, text) => (miss ? { block: "E_TOOL_BLOCKED", text } : null);

// 地址白名单只在这里声明一次。以前五处各写一份字面量，browser_open 只放行
// http(s)、act/tab 的 new 却放行 file:/data:，读代码的人会以为是漏网。
// 分两档：能取内容的只认网络页；能导航的按浏览器实际能开的页面算。
const URL_HTTP = /^https?:\/\//i;
const URL_PAGE = /^(https?:|about:|file:|data:)/i;
// cookie 属于“某个页面”，data: 没有稳定的 origin，不该拿来查 cookie。
const URL_COOKIE = /^(https?:|file:|about:)/i;

// 本机与内网地址：fetch 是带 <all_urls> 的直连，不加这道门，模型一句话就能读
// 本机中转、路由管理页、云元数据（169.254.169.254）。解析失败一律按内网处理——
// 宁可疑，不放行。
const PRIVATE_HOST = /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80:|f[cd][0-9a-f]{2}:)/i;
function privateHost(u) {
  try {
    const h = new URL(String(u)).hostname.replace(/^\[|\]$/g, "");
    return PRIVATE_HOST.test(h);
  } catch (e) { return true; }
}

export const TOOLS = dict({
  browser_read: {
    group: "read",
    desc: "读页：编号+正文；日常用 compact 只拿编号。",
    args: {
      compact: S.bool("只回编号（推荐）", { def: false }),
      max_chars: S.num("200-8000，默认 2500", { min: 200, max: 8000, def: 2500 }),
      cursor: S.num("续读位置", { min: 0 }),
    },
    budget: { expectMs: 3000, hardMs: 6000 },
    safe: true,
    run: "read",
  },
  browser_wait: {
    group: "read",
    desc: "等文字/选择器出现，≤15 秒，别反复 read。",
    args: {
      text: S.str("等这段文字出现", { maxLen: 200 }),
      selector: S.str("等选择器出现", { maxLen: 200 }),
      timeout_ms: S.num("默认 5000", { min: 100, max: 15000, def: 5000 }),
    },
    budget: { expectMs: 5000, hardMs: 15000 },
    safe: true,
    risk: (a) => need(!a.text && !a.selector,
      "wait 需要 text 或 selector；只说“等一下”没有可验证的完成条件"),
    run: "wait",
  },
  browser_fetch: {
    group: "net",
    desc: "取网址内容：正文/JSON/文档，不受 CSP 限。",
    args: {
      url: S.str("http(s) 地址", { required: true, pattern: URL_HTTP }),
      max_chars: S.num("200-8000，默认 2000", { min: 200, max: 8000, def: 2000 }),
      cursor: S.num("续读位置", { min: 0 }),
    },
    budget: { expectMs: 8000, hardMs: 12000, maxBytes: 8 * 1024 * 1024 },
    safe: true,
    risk: (a) => blocked(privateHost(a && a.url),
      "fetch 只取公网地址；本机/内网/元数据地址一律不走（会打到本机中转或云元数据）"),
    run: "fetch",
  },
  browser_search: {
    group: "net",
    desc: "搜线索：标题+链接，再 fetch 看。",
    args: {
      query: S.str("搜索词", { required: true, minLen: 1, maxLen: 200 }),
      max_chars: S.num("200-4000，默认 1500", { min: 200, max: 4000, def: 1500 }),
      cursor: S.num("上次回执的 cursor", { min: 0 }),
    },
    budget: { expectMs: 8000, hardMs: 12000 },
    safe: true,
    run: "search",
  },
  browser_click: {
    group: "act",
    desc: "点元素：编号或 by_text 描述，免 read。",
    args: {
      idx: S.num("元素编号", { required: true, unless: "by_text", int: true, min: 1 }),
      by_text: S.str("按文字片段定位", { maxLen: 60 }),
    },
    budget: { expectMs: 1500, hardMs: 4000 },
    risk: (a) => need(!a.idx && !a.by_text, "要给编号或 --by_text 描述"),
    run: "click",
  },
  browser_type: {
    group: "act",
    desc: "填字入框：编号/by_text 定位；都不给就填唯一的框。submit 提交并回报。",
    args: {
      idx: S.num("元素编号", { int: true, min: 1 }),
      text: S.str("要填的内容", { required: true, maxLen: 2000 }),
      by_text: S.str("按框自称定位，免 read", { maxLen: 60 }),
      submit: S.bool("按回车", { def: false }),
    },
    budget: { expectMs: 2000, hardMs: 5000 },
    safe: true,
    // 填进框里的可能就是密码/验证码。历史里只留长度，不留原文。
    secretArgs: ["text"],
    run: "type",
  },
  browser_press: {
    group: "act",
    desc: "按一个键：Enter/Escape/Tab；shift 可以按成换行",
    args: {
      key: S.str("键名", { required: true, maxLen: 40 }),
      shift: S.bool("按住 Shift（回车=换行）", { def: false }),
    },
    budget: { expectMs: 1500, hardMs: 4000 },
    safe: true,
    run: "press",
  },
  browser_scroll: {
    group: "act",
    desc: "滚页面；到底会说到头了。",
    args: {
      direction: S.one("方向", ["up", "down", "top", "bottom"], { def: "down" }),
      pages: S.num("滚几屏，默认 1", { min: 1, max: 10, def: 1 }),
    },
    budget: { expectMs: 2500, hardMs: 5000 },
    safe: true,
    run: "scroll",
  },
  browser_back: {
    group: "nav",
    desc: "后退一页",
    args: {},
    budget: { expectMs: 2000, hardMs: 5000 },
    safe: true,
    run: "back",
  },
  browser_open: {
    group: "nav",
    desc: "开新标签访问；后台留 active:false。",
    args: {
      url: S.str("完整地址", { required: true, pattern: URL_HTTP }),
      active: S.bool("默认 true", { def: true }),
    },
    budget: { expectMs: 3000, hardMs: 8000 },
    safe: true,
    run: "open",
  },
  browser_act: {
    group: "act",
    desc: "通用动作：点/双击/右键/悬停/勾选/拖拽/提交、页签与窗口。idx 或 by_text/selector/role/x 定位，免 read。",
    args: {
      action: S.one("动作", ACTIONS, { required: true }),
      idx: S.num("编号", { int: true, min: 1 }),
      selector: S.str("CSS 选择器", { maxLen: 300 }),
      by_text: S.str("可见文字", { maxLen: 120 }),
      role: S.str("ARIA role", { maxLen: 40 }),
      nth: S.num("第几个", { int: true, min: 1, max: 50, def: 1 }),
      value: S.str("选项/写入", { maxLen: 2000 }),
      x: S.num("视口 x", { min: 0 }),
      y: S.num("视口 y", { min: 0 }),
      to_idx: S.num("drag 编号", { int: true, min: 1 }),
      to_selector: S.str("drag 目标", { maxLen: 300 }),
      id: S.num("标签页/窗口 id", { int: true, min: 1 }),
      url: S.str("新窗口地址", { pattern: URL_PAGE, maxLen: 2000 }),
      index: S.num("move_tab 位置", { int: true, min: 0 }),
      zoom: S.num("1 = 100%", { min: 0.3, max: 3 }),
      pinned: S.bool("pinned 状态"),
      muted: S.bool("muted 状态"),
      active: S.bool("立即可见", { def: true }),
      incognito: S.bool("是否隐私窗口", { def: false }),
    },
    budget: { expectMs: 2500, hardMs: 6000 },
    risk: (a, ctx) => {
      // 只有页面内 DOM 动作才需要 idx/selector/文字/role/坐标。标签页和窗口
      // 子动作靠 id 定位，不能被 DOM 定位条件误杀；之前 switch_tab/focus_window
      // 即使带了 id 也会被这条前置检查拦住，工具目录里写了却永远跑不到。
      return need(actions.page.includes(a.action)
        && !a.idx && !a.selector && !a.by_text && !a.role && !(a.x != null && a.y != null),
      "这个页面动作需要 idx / selector / by_text / role / 坐标之一来定位")
        || need(["close_tab", "switch_tab", "close_window", "focus_window"].includes(a.action) && !a.id,
          a.action + " 必须点明 id")
        || need(a.action === "drag" && !a.to_idx && !a.to_selector, "drag 需要 to_idx 或 to_selector 指定拖到哪")
        || need(a.action === "select" && !a.value, "select 需要 value=选项原文")
        || (a.action === "paste"
          ? { confirm: "paste 会读系统剪贴板，里面有密码/验证码也可能被写进页面，确认？" }
          : null)
        || (a.action === "close_tab" && ctx && ctx.activeId && Number(a.id) === Number(ctx.activeId)
          ? { confirm: true, text: "这是你正在看的标签页，确定关掉？" }
          : null);
    },
    run: "act",
  },
  browser_tab: {
    group: "nav",
    desc: "标签页：list 列、switch 切、new 开、close 关（必带 id）。",
    args: {
      action: S.one("动作", ["list", "switch", "new", "close"], { required: true }),
      id: S.num("switch/close 必填", { int: true, min: 1 }),
      url: S.str("new 的地址", { pattern: URL_PAGE }),
    },
    budget: { expectMs: 1500, hardMs: 4000 },
    risk: (a, ctx) => need((a.action === "switch" || a.action === "close") && !a.id,
      a.action === "switch"
        ? "切标签页必须点明 id（先去 tab list 拿 id）"
        : "关标签页必须点明 id（先去 tab list 拿 id）；不点名就关当前页太危险")
      // 关掉的正好是当前页时才问一句；列表里的其它页不算。
      || (a.action === "close" && ctx && ctx.activeId && Number(a.id) === Number(ctx.activeId)
        ? { confirm: true, text: "这是你正在看的标签页，确定关掉？" }
        : null),
    run: "tab",
  },
  browser_query: {
    group: "read",
    desc: "精查页面：正文/HTML/链接/表单/输入/属性/数量，比 read 省字。",
    args: {
      kind: S.one("查什么", ["text", "html", "links", "forms", "inputs", "selection", "attrs", "style", "outline", "count"], { required: true }),
      selector: S.str("attrs/style/count 用", { maxLen: 300 }),
      idx: S.num("编号", { int: true, min: 1 }),
      attr: S.str("哪个属性", { maxLen: 80 }),
      max_chars: S.num("200-8000，默认 2000", { min: 200, max: 8000, def: 2000 }),
      cursor: S.num("续读位置", { min: 0 }),
    },
    budget: { expectMs: 2500, hardMs: 6000 },
    safe: true,
    risk: (a) => need((a.kind === "attrs" || a.kind === "style") && !a.idx && !a.selector,
      a.kind + " 需要 idx 或 selector")
      || need(a.kind === "count" && !a.selector, "count 需要 selector"),
    run: "query",
  },
  browser_storage: {
    group: "data",
    desc: "读写 cookie/本地会话存储。",
    args: {
      area: S.one("存储区", ["cookie", "local", "session"], { required: true }),
      action: S.one("动作", ["list", "get", "set", "remove", "clear"], { required: true }),
      key: S.str("键名", { maxLen: 200 }),
      value: S.str("set 的值", { maxLen: 4000 }),
      url: S.str("默认当前页", { maxLen: 2000, pattern: URL_COOKIE }),
      domain: S.str("cookie 域", { maxLen: 200 }),
      path: S.str("cookie 路径", { maxLen: 200 }),
      secure: S.bool("只走 HTTPS"),
      http_only: S.bool("cookie 禁止脚本读取"),
      same_site: S.one("cookie SameSite", ["no_restriction", "lax", "strict", "unspecified"]),
      expires: S.num("Unix 秒", { min: 0 }),
    },
    budget: { expectMs: 1500, hardMs: 4000 },
    secretArgs: ["value"],
    risk: (a) => need(["get", "set", "remove"].includes(a.action) && !a.key, "storage " + a.action + " 需要 key")
      // cookie 单独收口：这条通道能拿到 HttpOnly 的登录态（document.cookie 拿不到），
      // url 又是任意可控的，等于“任意站点的会话令牌”。读出来的值会原样进模型上下文，
      // 走云端 provider 时就等于出本机了。所以五个动作一律先问一句，和 clip.read 对齐。
      || (a.area === "cookie" ? { confirm: "会读写这个站点的 cookie（含 HttpOnly 登录态，内容会进模型上下文），确认？" } : null)
      || (a.action === "clear" ? { confirm: "清空这个站点的存储会让登录态/偏好一起没，确认？" } : null),
    run: "storage",
  },
  browser_clip: {
    group: "data",
    desc: "读写剪贴板。read 读刚复制的，write 覆盖。",
    args: {
      action: S.one("动作", ["read", "write"], { required: true }),
      text: S.str("要写入的文字", { maxLen: 20000 }),
    },
    budget: { expectMs: 1500, hardMs: 4000 },
    secretArgs: ["text"],
    risk: (a) => (a.action === "read"
      ? { confirm: "要读系统剪贴板，里面可能有密码/验证码，确认？" }
      : need(a.action === "write" && !a.text, "clip write 需要 text")),
    run: "clip",
  },
  browser_data: {
    group: "data",
    desc: "下载/历史/书签：list/search 只读，其余改写。",
    args: {
      kind: S.one("数据类", ["downloads", "history", "bookmarks"], { required: true }),
      action: S.one("动作", ["list", "search", "add", "remove", "clear", "start", "cancel", "erase", "open"], { required: true }),
      query: S.str("搜索词", { maxLen: 200 }),
      url: S.str("add/start 的地址", { maxLen: 2000, pattern: /^https?:/i }),
      title: S.str("add 书签的标题", { maxLen: 200 }),
      id: S.str("remove/cancel/erase/open 用", { maxLen: 80 }),
      limit: S.num("返回条数，默认 20", { int: true, min: 1, max: 100, def: 20 }),
    },
    budget: { expectMs: 2000, hardMs: 5000 },
    risk: (a) => {
      // 一个全局动作 enum 不代表每种数据都支持它；先按 kind 收口，
      // 避免“downloads clear”先弹确认、再在执行层报不认识。
      const acts = DATA_ACTIONS[a.kind] || [];
      return need(!acts.includes(a.action),
        "data " + (a.kind || "?") + " 不支持 " + (a.action || "?") + "；可用：" + (acts.join(" / ") || "（无）"))
        || need(["remove", "cancel", "erase", "open"].includes(a.action) && !a.id, "data " + a.action + " 必须点明 id")
        || need((a.action === "start" || a.action === "add") && !a.url, a.action + " 需要 url")
        || (a.action === "clear" ? { confirm: "要清空这类浏览器数据，确认？" } : null)
        || (a.action === "remove" ? { confirm: "要删掉这条记录/书签，确认？" } : null)
        // 下载是“先落盘、再执行”的半条链：start 落盘，open 交给系统处理器。
        // 这两步以前都没有确认，合起来就是“下载一个可执行文件并运行”。
        || (a.action === "erase" ? { confirm: "要删掉这个已下载文件，确认？" } : null)
        || (a.action === "start" ? { confirm: "要往磁盘下载这个文件，确认？" } : null)
        || (a.action === "open" ? { confirm: "会用系统默认程序打开这个已下载文件（可能是可执行文件），确认？" } : null)
        // 历史是本人行踪：以前这条只写在 privacyOf 里，而 privacyOf 只在
        // “已经存在 confirm”时才被调用，等于一次都没关上。
        || (a.kind === "history" && (a.action === "list" || a.action === "search")
          ? { confirm: "要把浏览历史发进模型上下文，确认？" } : null);
    },
    run: "data",
  },
  browser_html: {
    group: "act",
    desc: "把 HTML 渲染成真页面（表格/报表），新开标签显示。",
    args: {
      html: S.str("HTML 片段", { required: true, maxLen: 200000 }),
      title: S.str("页面标题", { maxLen: 80, def: "Xeno" }),
    },
    budget: { expectMs: 2000, hardMs: 6000 },
    risk: () => null,
    run: "html",
  },
});

// ── 工具目录元数据 ────────────────────────────────────────────────────────────
// 只补“选型需要、但参数 schema 不该重复写”的字段。目录、路由、执行前校验、
// 并发调度、轨迹复盘全部读这一份，避免提示词、执行器、中转各写一套判断。
//
// effect：read 只读 / net 取网络 / nav 导航 / write 改页面或数据 / destructive 不可逆
// stateful：是否依赖当前标签页、登录态、焦点这类单一有状态资源
// concurrency：safe 可同轮并发 / serial 必须串行 / lease 按标签页租约（当前 18 个工具
//              还没有 lease 场景，先留枚举，不造实现）
const TOOL_META = {
  browser_read: {
    brief: "读当前页正文和可操作元素",
    notFor: "不执行 JS、不写页面、不读历史；要取网页源码用 fetch",
    tab: true, effect: "read", stateful: false, concurrency: "safe", resident: true,
    returns: "页面身份 + 带编号元素 + 正文/游标",
  },
  browser_wait: {
    brief: "等文字或选择器出现",
    notFor: "不拿 wait 代替 read；等不到先换选择器，不要无限加时",
    tab: true, effect: "read", stateful: true, concurrency: "serial", resident: true,
    returns: "等待结果与耗时",
  },
  browser_fetch: {
    brief: "抓取指定网址的正文",
    notFor: "不读当前页 DOM、不点击、不带登录态；要页内操作用 read",
    effect: "net", stateful: false, concurrency: "safe", resident: false,
    returns: "标题 + 正文 + 游标",
  },
  browser_search: {
    brief: "搜线索，返回标题和链接",
    notFor: "不替代站内搜索框；要填关键词并提交用 type",
    effect: "net", stateful: false, concurrency: "safe", resident: false,
    returns: "结果列表（标题/链接/摘要）",
  },
  browser_click: {
    brief: "点元素（编号，或 by_text 描述）",
    notFor: "不按屏幕坐标点视觉位置（用 act click_at）",
    tab: true, effect: "write", stateful: true, concurrency: "serial", resident: true,
    returns: "点击后的页面变化摘要",
  },
  browser_type: {
    brief: "填字入框（编号/by_text/唯一框）",
    notFor: "不填非输入框/富文本；不代替 press 发组合键",
    irreversible: "带 submit 会提交表单，内容可能就此发出去",
    tab: true, effect: "write", stateful: true, concurrency: "serial", resident: true,
    returns: "输入结果与是否提交",
  },
  browser_press: {
    brief: "按一个键（Enter/Esc/方向键等）",
    notFor: "不长按；除了 shift 之外不发别的组合键",
    tab: true, effect: "write", stateful: true, concurrency: "serial", resident: false,
    returns: "按键后的页面变化摘要",
  },
  browser_scroll: {
    brief: "滚动当前页",
    notFor: "不滚元素内部；要把元素滚进视野用 act scroll_into_view",
    tab: true, effect: "write", stateful: true, concurrency: "serial", resident: false,
    returns: "滚动后的位置/可见区域",
  },
  browser_back: {
    brief: "后退一页",
    notFor: "不代替 open 新开；不用于关闭标签（用 tab close）",
    tab: true, effect: "nav", stateful: true, concurrency: "serial", resident: false,
    returns: "后退后的页面身份",
  },
  browser_open: {
    brief: "新开标签并打开网址",
    notFor: "不在当前页内跳转；不在已有标签间切换（用 tab switch）",
    effect: "nav", stateful: true, concurrency: "serial", resident: true,
    returns: "新标签 id + 页面身份",
  },
  browser_act: {
    brief: "专用工具表达不了的定位动作与标签页级子动作",
    notFor: "不替代 click/type/open/tab/back；定位用双击/右键/悬停/勾选/拖拽/坐标，刷新/前进/新窗口才用它",
    irreversible: "submit / reset / close_tab 等动作不可撤销",
    tab: true, effect: "write", stateful: true, concurrency: "serial", resident: false,
    returns: "动作结果与页面变化",
  },
  browser_tab: {
    brief: "列/切/关标签页",
    notFor: "新开标签用 open；不要不拿 id 就 close",
    irreversible: "close 会关掉标签，里面没保存的内容会丢",
    effect: "nav", stateful: true, concurrency: "serial", resident: false,
    returns: "标签列表或切换/关闭结果",
  },
  browser_query: {
    brief: "按选择器查结构化信息",
    notFor: "不替代 read 的编号清单；不执行 JS；要整页正文用 read",
    tab: true, effect: "read", stateful: true, concurrency: "safe", resident: false,
    returns: "text/html/links/forms/inputs 等结构化结果",
  },
  browser_storage: {
    brief: "读写 cookie/local/session 存储",
    notFor: "不读页面正文；不清空存储除非用户明确要求",
    irreversible: "clear/remove 会清掉登录态与偏好，不可恢复",
    tab: true, effect: "destructive", stateful: true, concurrency: "serial", resident: false,
    returns: "存储键值或操作结果",
  },
  browser_clip: {
    brief: "读写系统剪贴板",
    notFor: "不替代页面内复制；不把剪贴板内容当页面正文",
    tab: true, effect: "write", stateful: false, concurrency: "serial", resident: false,
    returns: "剪贴板文本或写入结果",
  },
  browser_data: {
    brief: "查/改下载、历史、书签",
    notFor: "不读页面正文；删除/清空必须点明对象",
    irreversible: "remove/clear/erase 删掉后不可恢复（erase 会永久删除下载文件）",
    effect: "destructive", stateful: false, concurrency: "serial", resident: false,
    returns: "记录列表或操作结果",
  },
  browser_html: {
    brief: "把一段 HTML 渲成新页面",
    notFor: "不覆盖当前页；不拿它做网页抓取",
    effect: "write", stateful: false, concurrency: "serial", resident: false,
    returns: "新页面标签 id 与标题",
  },
};

for (const [name, meta] of Object.entries(TOOL_META)) {
  if (TOOLS[name]) Object.assign(TOOLS[name], meta);
}

export const BASE_SET = Object.keys(TOOLS);
