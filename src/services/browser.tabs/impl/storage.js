import { fail } from "../../../core/index.js";

export function createStorage(b, core) {
  return async function storage(args) {
    const a = args || {};
    if (a.area !== "cookie") return core.ask("storage", a, { tabId: a.tabId });
    if (!b.cookies) throw fail("E_TOOL_FAIL", { message: "没有 cookies 权限" });
    const t = await core.tabOf(a.tabId);
    const url = a.url || t.url;
    if (a.action === "list") {
      const rows = await b.cookies.getAll({ url });
      return rows.map((c) => (c.name + " = " + String(c.value || "").slice(0, 200) + (c.httpOnly ? " [HttpOnly]" : ""))).join("\n") || "（没有 cookie）";
    }
    if (a.action === "get") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "cookie get 需要 key" });
      const rows = await b.cookies.getAll({ url, name: a.key });
      return rows.length ? String(rows[0].value || "") : "";
    }
    if (a.action === "set") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "cookie set 需要 key" });
      const one = { url, name: a.key, value: String(a.value == null ? "" : a.value) };
      if (a.domain) one.domain = a.domain;
      if (a.path) one.path = a.path;
      if (a.secure != null) one.secure = !!a.secure;
      if (a.http_only != null) one.httpOnly = !!a.http_only;
      if (a.same_site) one.sameSite = a.same_site;
      if (a.expires) one.expirationDate = Number(a.expires);
      const got = await b.cookies.set(one);
      return "写了 cookie " + got.name;
    }
    if (a.action === "remove") {
      if (!a.key) throw fail("E_TOOL_ARGS", { message: "cookie remove 需要 key" });
      // Firefox 的 cookies.remove 用 null 表示「本来就没有这条」。
      // 不检查就是 fail-open：回了「删了」，实际什么都没删。
      // clear 那一支早就检查了，这里漏了。
      const gone = await b.cookies.remove({ url, name: a.key });
      if (gone === null) return "本来就没有 cookie " + a.key + "，没有可删的";
      return "删了 cookie " + a.key;
    }
    if (a.action === "clear") {
      const rows = await b.cookies.getAll({ url });
      let gone = 0;
      for (const c of rows) {
        try { if (await b.cookies.remove({ url, name: c.name }) !== null) gone += 1; } catch (e) { /* best-effort：单个失败不冒充清理成功 */ }
      }
      return "清了这个站点的 " + gone + " 个 cookie" + (gone < rows.length ? "（" + (rows.length - gone) + " 个没删掉）" : "");
    }
    throw fail("E_TOOL_ARGS", { message: "不认识的 cookie 动作：" + a.action });
  };
}
