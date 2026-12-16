import { fail, isMiyu, safeCall } from "../../../../core/index.js";
import { presentText } from "../../../../lib/errors/index.js";

// UI 回调不能反过来杀死工具；异常边界在 core.safeCall 一处收口。
export const makeEmitTool = () => (fn, arg) => safeCall(fn, arg);

export function makeTabFor(registry) {
  const isTabTool = (name) => {
    const tool = registry && typeof registry.toolOf === "function" ? registry.toolOf(name) : null;
    return !!(tool && tool.tab);
  };
  // 页工具必须在缓存/在途表之前拿到这一刻的 tab；解析失败不能回落 0，
  // 否则 0 会被执行器当成“未指定”并落到当前页，用户可能拿旧页编号点新页。
  const tabFor = async (name, raw) => {
    if (!isTabTool(name)) return raw;
    let id = raw;
    if (typeof raw === "function") {
      try {
        id = await raw();
      } catch (e) {
        if (isMiyu(e) && e.code === "E_PAGE_GONE") throw e;
        throw fail("E_PAGE_GONE", { message: "取不到当前标签页：" + presentText(e), cause: e });
      }
      if (id === undefined || id === null || id === "") {
        throw fail("E_PAGE_GONE", { message: "取不到当前标签页，拒绝把页工具落到当前页" });
      }
    }
    if (id === undefined || id === null || id === "") return id;
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) {
      throw fail("E_PAGE_GONE", { message: "标签页 id 无效（" + String(id) + "），拒绝退回当前页" });
    }
    return n;
  };
  return { isTabTool, tabFor };
}
