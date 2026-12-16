import { fail } from "../../../core/index.js";
import { isFileUrl } from "../../../lib/net.js";
import actions from "../../../../contracts/actions.json" with { type: "json" };

const PAGE_ACTIONS = new Set(actions.page);

export function createControl(b, core) {
  return async function control(args) {
    const a = args || {};
    const act = String(a.action || "");
    if (PAGE_ACTIONS.has(act)) return core.ask("act", a, { tabId: a.tabId });
    const t = a.id ? { id: a.id } : (a.tabId ? { id: a.tabId } : await core.current());
    if (act === "back") { await b.tabs.goBack(t.id); return "后退了一页（[" + t.id + "]）"; }
    if (act === "forward") { await b.tabs.goForward(t.id); return "前进了一页（[" + t.id + "]）"; }
    if (act === "reload" || act === "hard_reload") {
      await b.tabs.reload(t.id, { bypassCache: act === "hard_reload" });
      return (act === "hard_reload" ? "硬刷新" : "刷新") + "了 [" + t.id + "]";
    }
    if (act === "stop") {
      if (typeof b.tabs.executeScript !== "function") throw fail("E_TOOL_FAIL", { message: "这个浏览器不支持停止加载" });
      await b.tabs.executeScript(t.id, { code: "window.stop()" });
      return "停了 [" + t.id + "] 的加载";
    }
    if (act === "new_tab") {
      const url = String(a.url || "about:blank").trim();
      if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不能由模型打开：会把本机文件内容带进模型上下文" });
      const nt = await b.tabs.create({ url, active: a.active !== false });
      return { text: "开了 [" + nt.id + "] " + url, meta: { tabId: nt.id } };
    }
    if (act === "close_tab") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "close_tab 必须点明 id" });
      await b.tabs.remove(a.id); return "关了 [" + a.id + "]";
    }
    if (act === "switch_tab") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "switch_tab 必须点明 id" });
      await b.tabs.update(a.id, { active: true }); return "切到 [" + a.id + "]";
    }
    if (act === "duplicate_tab") {
      const nt = await b.tabs.duplicate(t.id);
      return { text: "复制了 [" + t.id + "] → [" + nt.id + "]", meta: { tabId: nt.id } };
    }
    if (act === "move_tab") { await b.tabs.move(t.id, { index: Number(a.index) || 0 }); return "移动了 [" + t.id + "] 到第 " + (Number(a.index) || 0) + " 位"; }
    if (act === "pin_tab" || act === "unpin_tab") {
      const pinned = act === "pin_tab";
      await b.tabs.update(t.id, { pinned });
      return (pinned ? "固定" : "取消固定") + "了 [" + t.id + "]";
    }
    if (act === "mute_tab" || act === "unmute_tab") {
      const muted = act === "mute_tab";
      await b.tabs.update(t.id, { muted });
      return (muted ? "静音" : "取消静音") + "了 [" + t.id + "]";
    }
    if (act === "zoom_tab") {
      const z = Math.max(0.3, Math.min(3, Number(a.zoom) || 1));
      // Firefox 只认 setZoom(tabId, zoom)。以前的 fallback 传 {tabId, zoom}
      // 是 Chromium 的签名，在 Firefox 上必然也失败——等于失败还报成功。
      await b.tabs.setZoom(t.id, z);
      return "把 [" + t.id + "] 缩放到 " + Math.round(z * 100) + "%";
    }
    if (act === "list_windows") {
      const ws = await b.windows.getAll({ populate: true });
      return ws.map((w) => (w.focused ? "* " : "  ") + "[" + w.id + "] " + w.tabs.length + " tabs · " + (w.type || "normal")).join("\n");
    }
    if (act === "new_window") {
      const url = String(a.url || "about:blank").trim();
      if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不能由模型打开：会把本机文件内容带进模型上下文" });
      const nw = await b.windows.create({ url, incognito: !!a.incognito });
      return { text: "开了窗口 [" + nw.id + "] " + url, meta: { windowId: nw.id } };
    }
    if (act === "close_window") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "close_window 必须点明 id" });
      await b.windows.remove(a.id); return "关了窗口 [" + a.id + "]";
    }
    if (act === "focus_window") {
      if (!a.id) throw fail("E_TOOL_ARGS", { message: "focus_window 必须点明 id" });
      await b.windows.update(a.id, { focused: true }); return "聚焦了窗口 [" + a.id + "]";
    }
    throw fail("E_TOOL_ARGS", { message: "不认识的动作：" + act });
  };
}
