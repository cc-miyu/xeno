import { fail } from "../../../../core/index.js";

const SHOT_MAX = 12 * 1024 * 1024;

export function createCapture({ b, tabs, shots, nextShot }) {
  return async function capture(tabId) {
    if (!b || !b.tabs || typeof b.tabs.captureVisibleTab !== "function") {
      throw fail("E_INTERNAL", { message: "这个环境没有截图接口" });
    }
    // 调用方已经给了 tabId 就不再查一遍活动标签页；只有没给时才查当前页。
    const tab = tabId && b.tabs && typeof b.tabs.get === "function"
      ? await b.tabs.get(tabId)
      : await tabs.current();
    let image = "";
    try {
      const win = Number(tab.windowId) || (b.windows && b.windows.WINDOW_ID_CURRENT) || 0;
      image = await b.tabs.captureVisibleTab(win, { format: "jpeg", quality: 92 });
    } catch (e) {
      const msg = String((e && e.message) || e);
      throw fail("E_TOOL_FAIL", {
        message: /permission|denied|not allowed|拒绝|权限/i.test(msg)
          ? "Firefox 没让截这一页（内部页、设置页或受保护页面通常会拒绝）"
          : "这一页截不出来：" + msg.slice(0, 100),
        cause: e,
      });
    }
    if (!/^data:image\//.test(String(image || ""))) {
      throw fail("E_TOOL_FAIL", { message: "截图没有返回图片数据" });
    }
    if (image.length > SHOT_MAX) throw fail("E_TOOL_FAIL", { message: "截图太大了，先关掉高清图或缩小窗口再试" });
    const shotId = "shot" + (nextShot() ).toString(36);
    shots.set(shotId, image);
    while (shots.size > 4) shots.delete(shots.keys().next().value);
    return {
      shotId,
      image,
      title: String(tab.title || "").slice(0, 120),
      url: String(tab.url || "").slice(0, 240),
      tabId: tab.id,
    };
  };
}
