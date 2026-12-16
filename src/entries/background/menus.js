// 右键菜单：三项都只走「读页面 → 写剪贴板」，不碰 cookie/存储/历史，不需要确认。
// 菜单位置由 Firefox 决定，这里只负责注册与分发；失败一律进日志，不静默。
export function registerMenus({ api, ready, host, log }) {
  if (!api || !api.menus || !api.menus.onClicked) return;
  const items = [
    ["xeno.read", "Xeno：读这一页（复制编号）", true],
    ["xeno.text", "Xeno：复制本页正文", false],
    ["xeno.link", "Xeno：复制本页链接", null],
  ];
  try { api.menus.removeAll(); } catch (e) { /* best-effort：首次安装没有旧菜单 */ }
  for (const [id, title] of items) {
    try { api.menus.create({ id, title, contexts: ["page", "selection"] }); }
    catch (e) { log.warn("menu create failed", { id: String(e && e.message) }); }
  }
  async function run(id, tabId) {
    const ex = host.api("tool.executor");
    if (id === "xeno.link") {
      const t = await api.tabs.get(tabId);
      return ex.run("browser_clip", { action: "write", text: String((t && t.url) || "") }, { tabId });
    }
    const compact = id === "xeno.read";
    const page = await ex.run("browser_read", compact ? { compact: true } : {}, { tabId });
    return ex.run("browser_clip", { action: "write", text: String((page && page.text) || "") }, { tabId });
  }
  api.menus.onClicked.addListener((info, tab) => {
    const id = String((info && info.menuItemId) || "");
    const tabId = Number(tab && tab.id);
    if (!Number.isInteger(tabId) || !id.startsWith("xeno.")) return;
    ready.then(() => run(id, tabId)).catch((e) => log.warn("menu failed", { id, code: String((e && e.code) || ""), message: String(e && e.message) }));
  });
}
