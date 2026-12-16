import { fail } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";

// 标签页生命周期：当前页、按 id 取页、页面脚本注入、单次往返。
// 只做“找到页、把消息送到页、把页面的错误翻成人话”。
// 某个动作怎么重试、怎么和停止赛跑、怎么加硬上限，在 page-talk.js。
export function createTabCore(b) {
  async function current() {
    if (!b || !b.tabs) throw fail("E_INTERNAL", { message: "没有 tabs 权限" });
    const list = await b.tabs.query({ active: true, currentWindow: true });
    const t = list && list[0];
    if (!t) throw fail("E_PAGE_GONE", { message: "没有活动标签页" });
    return t;
  }

  // 任务一旦锁定到某个标签页，后续的读/写/后退/存储都不能被用户临时
  // 切页带走；没有 id 才回落到当前活动页。tab id 为正整数，0 视作未指定。
  async function tabOf(tabId) {
    if (!tabId) return current();
    if (!b || !b.tabs || typeof b.tabs.get !== "function") {
      throw fail("E_INTERNAL", { message: "没有 tabs.get 权限" });
    }
    const t = await b.tabs.get(tabId);
    if (!t) throw fail("E_PAGE_GONE", { message: "标签页 " + tabId + " 已经不在了" });
    return t;
  }

  // 有些调用方只给 id（用户说“这个标签”），拿不到 url 就没法判断内部页。
  // 这里统一补一次；补不到就按普通页处理，不因为查 URL 失败而拒绝动作。
  // get 成功但返回 undefined（标签页刚好在这几十毫秒里被关掉）时必须保留手里
  // 那个 {id}，否则返回 undefined，调用方读 tab.url 会抛 TypeError——
  // 用户看到的是「服务内部出错」，而不是「标签页已经不在了」。
  const tabFor = async (tabId) => {
    let t = tabId ? { id: tabId } : await current();
    if (!t.url && b.tabs && typeof b.tabs.get === "function") {
      try { t = (await b.tabs.get(t.id)) || t; } catch (e) { /* best-effort */ }
    }
    return t;
  };

  const pageCall = async (tabId, op, args) => {
    const res = await b.tabs.sendMessage(tabId, { __miyu: true, op, args: args || {} });
    if (!res) throw fail("E_PAGE_GONE", { message: "页面没回话（可能要刷新一次才认得这个扩展）" });
    if (res.ok === false) {
      // 页面层打包过来的字段一个都不丢：code 之外的 stage/url/selector/stack
      // 是排障的唯一证据。以前这里只剩 code + 200 字，等于把证据扔在边界上。
      const raw = res.error && typeof res.error === "object" ? res.error : { message: String(res.error || "") };
      const err = coerce(raw, "E_TOOL_FAIL");
      for (const k of Object.keys(raw)) if (k !== "code" && k !== "message" && raw[k] != null && raw[k] !== "") err[k] = raw[k];
      throw err;
    }
    return res.data;
  };

  const pageAlive = async (tabId) => {
    try {
      const r = await b.tabs.sendMessage(tabId, { __miyu: true, op: "ping", args: {} });
      return !!(r && r.ok);
    } catch (e) { return false; }
  };

  // 页面脚本不再由 manifest 注入每一个标签页，只在第一次真正要动页面时注入。
  // 代价是首次动作多几十毫秒；换来每个普通标签页少背 53KB 脚本和一份页面盒。
  const injectPage = async (tabId, cause) => {
    if (!b.tabs || typeof b.tabs.executeScript !== "function") {
      throw fail("E_PAGE_GONE", { message: "这一页还没注入 Xeno，当前浏览器也不支持按需注入", cause });
    }
    try {
      await b.tabs.executeScript(tabId, { file: "page.bundle.js" });
    } catch (e) {
      throw fail("E_PAGE_GONE", {
        message: "这一页不允许注入 Xeno（" + String((e && e.message) || e).slice(0, 80) + "）；换普通网页，或刷新后再试",
        cause: e,
      });
    }
  };

  return { current, tabOf, tabFor, pageCall, pageAlive, injectPage };
}
