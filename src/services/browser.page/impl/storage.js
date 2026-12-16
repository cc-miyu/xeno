import { fail } from "../../../core/index.js";

export function makeStorage(w) {
  function storage(args) {
    const a = args || {};
    // 页面侧只认 local/session。以前 cookie 落到 else 分支会被当成 localStorage
    // 悄悄写一遍；cookie 归后台 cookies API，走到这里就是调用方拼错了，必须报错。
    if (a.area !== "local" && a.area !== "session") {
      throw fail("E_TOOL_ARGS", { message: "页面存储只有 local / session；cookie 走后台" });
    }
    const area = a.area === "session" ? w.sessionStorage : w.localStorage;
    if (!area) throw fail("E_TOOL_FAIL", { message: "这个页面没有 " + a.area + " 存储" });
    if (a.action === "list") {
      const rows = [];
      for (let i = 0; i < area.length; i += 1) {
        const k = area.key(i);
        rows.push(k + " = " + String(area.getItem(k) || "").slice(0, 200));
      }
      return rows.join("\n") || "（空）";
    }
    if (a.action === "get") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "storage get 需要 key" });
      return String(area.getItem(String(a.key)) || "");
    }
    if (a.action === "set") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "storage set 需要 key" });
      area.setItem(String(a.key), String(a.value == null ? "" : a.value)); return "写入了 " + a.key;
    }
    if (a.action === "remove") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "storage remove 需要 key" });
      area.removeItem(String(a.key)); return "删了 " + a.key;
    }
    if (a.action === "clear") { area.clear(); return "清空了 " + a.area; }
    throw fail("E_TOOL_ARGS", { message: "存储动作不认识：" + a.action });
  }
  return storage;
}
