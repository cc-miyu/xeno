import { fail, isMiyu, safeCall } from "../../../../core/index.js";
import { presentText } from "../../../../lib/errors/index.js";
import { mask } from "../../../../lib/index.js";

// UI 回调不能反过来杀死工具；异常边界在 core.safeCall 一处收口。
// 发给 UI 的 tool 事件可能带 args（侧栏 chip 点开会展示），敏感参数按工具声明的
// secretArgs 先掩码，原文只留在本次执行里，不进 UI。
export const makeEmitTool = (registry) => (fn, arg) => {
  const raw = arg && arg.args;
  const tool = registry && typeof registry.toolOf === "function" ? registry.toolOf(arg && arg.name) : null;
  const keys = tool && tool.secretArgs;
  if (raw && keys && keys.length) arg = Object.assign({}, arg, { args: mask(raw, keys) });
  return safeCall(fn, arg);
};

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
