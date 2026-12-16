import { fail } from "../../../core/index.js";
import { isFileUrl } from "../../../lib/net.js";

// 同一轮里模型可能把“打开”重复调用两次：第一次只拿到标签 id，页面还在加载，
// 它没读正文就又 open 一次。不能靠时间窗去猜“用户是不是真的想开第二个”，
// 用本轮 turn 对象做作用域，同一个 URL 只创建一个标签，后续调用切回已有页。
const OPENED = new WeakMap();

const openKey = (url) => {
  try {
    const u = new URL(url);
    return u.origin + u.pathname.replace(/\/+$/, "") + u.search;
  } catch (e) {
    return String(url || "");
  }
};

const openedOf = (ctx) => {
  const turn = ctx && ctx.turn;
  if (!turn || typeof turn !== "object") return null;
  let seen = OPENED.get(turn);
  if (!seen) { seen = new Map(); OPENED.set(turn, seen); }
  return seen;
};

export function createCommands(b, core) {
  async function open(args, ctx) {
    // 执行器把整个参数对象交给 doer；这里必须解包，不能直接把对象塞给 tabs.create。
    // 以前 open(url) 收到的是 { url }，浏览器实际拿到的是 [object Object]。
    const a = typeof args === "string" ? { url: args } : (args || {});
    const url = String(a.url || "").trim();
    if (!url) throw fail("E_TOOL_ARGS", { message: "open 需要网址" });
    if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不能由模型打开：会把本机文件内容带进模型上下文" });
    // 用户说“打开”就是要看到新页；后台留着不动必须显式 active:false。
    const active = a.active !== false;
    const seen = openedOf(ctx);
    const key = openKey(url);
    const prior = seen && seen.get(key);
    if (prior) {
      let tab = null;
      try { tab = await b.tabs.get(prior); } catch (e) { tab = null; }
      if (tab) {
        if (active) await b.tabs.update(prior, { active: true });
        return {
          text: "这个网址本轮已经开过，切到已有标签页：" + url + "（id " + prior + "）",
          meta: { tabId: prior, reused: true },
        };
      }
      // 标签被用户关掉了：允许重新创建，不把失效 id 记在本轮里。
      seen.delete(key);
    }
    const t = await b.tabs.create({ url, active });
    if (seen && t && t.id) seen.set(key, t.id);
    return {
      text: (active ? "打开并切到新标签页：" : "开了新标签页：") + url
        + "（id " + t.id + (active ? "，当前页已切过去）" : "，当前这页没动；要读它先 tab switch " + t.id + "）"),
      meta: { tabId: t.id },
    };
  }

  async function tab(args) {
    const a = args || {};
    if (a.action === "list") {
      // 全量查：动作层取的是“最近聚焦窗口的 active tab”，这里若只查 currentWindow，
      // 多窗口时列表会漏掉动作能打到的页，用户按编号切过去会失败。
      const all = await b.tabs.query({});
      const cut = (s, n) => String(s || "").slice(0, n);
      // 一个窗口几十个标签全列出来，既吃上下文，编号也难数。只列前 20 个。
      const shown = all.slice(0, 20);
      const rest = all.length - shown.length;
      const lines = shown.map((t) => (t.active ? "* " : "  ") + "[" + t.id + "] " + cut(t.title || "(无标题)", 50) + " · " + cut(t.url, 60));
      if (rest > 0) lines.push("…还有 " + rest + " 个没列（先关掉不用的再 list）");
      return { text: lines.join("\n") };
    }
    if (a.action === "switch") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "切标签页必须点明 id" });
      await b.tabs.update(a.id, { active: true });
      return "切到 [" + a.id + "]";
    }
    if (a.action === "new") {
      const url = String(a.url || "about:blank").trim();
      if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不能由模型打开：会把本机文件内容带进模型上下文" });
      const t = await b.tabs.create({ url, active: true });
      return "开了 [" + t.id + "] " + url;
    }
    if (a.action === "close") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "关标签页必须点明 id" });
      await b.tabs.remove(a.id);
      return "关了 [" + a.id + "]";
    }
    throw fail("E_TOOL_ARGS", { message: "不认识的 tab 动作：" + a.action });
  }

  async function back(args) {
    const t = await core.tabOf(args && args.tabId);
    await b.tabs.goBack(t.id);
    return "回了一页（现在 id " + t.id + "）";
  }

  async function html(args) {
    const src = String(args.html || "");
    const title = String(args.title || "Xeno");
    const full = "<!doctype html><meta charset=utf-8><title>" + title.replace(/[<&>]/g, "") + "</title>" + src;
    const dataUrl = "data:text/html;charset=utf-8," + encodeURIComponent(full);
    let t;
    try {
      t = await b.tabs.create({ url: dataUrl, active: true });
    } catch (e) {
      // 不能退到 blob：blob URL 的 origin 是创建它的页面（moz-extension://<uuid>），
      // 模型生成的 HTML 会在扩展 origin 下执行，能摸到 storage.local 里的 API key。
      // 宁可明确失败，也不把不可信页面放进扩展同源环境。
      throw fail("E_TOOL_FAIL", {
        message: "浏览器拒绝用 data: URL 打开新标签（大概率是策略拦截）。这条 fallback 已封死：blob 会让页面跑在扩展 origin 下，能读到你的密钥。换个方式——用 tabs new 开空白页后再注入，或先落成本地文件。",
        retryable: false,
      });
    }
    return { text: "渲染成新标签页了「" + title + "」（id " + t.id + "），看完关掉就行", meta: { tabId: t.id } };
  }

  return { open, tab, back, html };
}
