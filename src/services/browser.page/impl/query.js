import { fail } from "../../../core/index.js";
import { truncate } from "../../../lib/index.js";
import { isShown, safeHtml, isSecretField as secretField } from "./read.js";

// 查询族：正文、HTML、链接、表单、输入、选区、属性、样式、outline、计数。
export function createQuery(dom) {
  const { d, w, deepAll, targetOf, bodyText, renumber, LABEL, viewOf } = dom;

  return function query(args) {
    const a = args || {};
    // 同一次查询里的可见性只算一遍：links/forms/inputs 的候选和标签共用。
    const seen = new WeakMap();
    const cap = Number(a.max_chars) > 0 ? Number(a.max_chars) : 2000;
    const from = Number(a.cursor) > 0 ? Number(a.cursor) : 0;
    const cut = (text) => {
      const got = truncate(String(text || ""), cap, from);
      return { text: got.text, hasMore: got.hasMore, cursor: got.hasMore ? got.cursor : from + (got.text || "").length };
    };
    // 定位只有一个入口：给了任何定位条件就交给 targetOf，没给就返回 null
    // （html/attrs 这类查询不带定位时，调用方自己拿 documentElement 当根）。
    // 原来这里自己写了一遍 idx → find / selector → deepAll，等于把 targetOf 的
    // 前两个分支复制了一份，还顺手丢掉了 role / by_text / nth。
    const target = () => (a.idx || a.selector || a.role || a.by_text ? targetOf(a) : null);
    if (a.kind === "text") return cut(bodyText());
    if (a.kind === "html") {
      const root = target() || d.documentElement;
      return cut(root ? safeHtml(root) : "");
    }
    if (a.kind === "links") {
      const rows = deepAll(d, "a[href]", [], 200)
        .filter((el) => isShown(el, true, seen))
        .map((el) => LABEL(el, seen).slice(0, 80) + " · " + el.href);
      return cut(rows.join("\n"));
    }
    if (a.kind === "forms") {
      const rows = Array.from(d.querySelectorAll("form"))
        .filter((f) => isShown(f, true, seen))
        .map((f, i) => "[" + (i + 1) + "] " + (f.getAttribute("action") || w.location.href) + " · " + (f.method || "get")
          + " · " + Array.from(f.elements).filter((x) => isShown(x, true, seen)).map((x) => x.name || x.id || x.type).join(", "));
      // 豆包、GitHub 这类把输入框裸放在 div 里，只查 form 会回“没有表单”，模型误判不可填。
      // 契约测试要求这句必须出现，所以在同一句里把出路写上，模型能直接改用 inputs。
      return cut(rows.join("\n") || "（没有表单；控件用 inputs）");
    }
    if (a.kind === "inputs") {
      const els = deepAll(d, "input,textarea,select", [], 200).filter((el) => isShown(el, true, seen));
      const rows = els.map((el, i) => {
        const value = secretField(el) ? "••••" : String(el.value || "").slice(0, 80);
        return "[" + (i + 1) + "] " + el.tagName.toLowerCase() + " " + (el.type || "") + " name=" + (el.name || "") + " value=" + JSON.stringify(value);
      });
      return cut(rows.join("\n"));
    }
    if (a.kind === "selection") return cut(String(w.getSelection().toString()));
    if (a.kind === "attrs") {
      const el = target();
      if (!el) throw fail("E_TOOL_ARGS", { message: "attrs 需要 selector 或 idx" });
      const secret = secretField(el);
      const rows = Array.from(el.attributes).filter((x) => !a.attr || x.name === a.attr).map((x) => x.name + "=" + JSON.stringify(x.name === "value" && secret ? "••••" : x.value.slice(0, 300)));
      return cut(rows.join("\n") || "（没有属性）");
    }
    if (a.kind === "style") {
      const el = target();
      if (!el) throw fail("E_TOOL_ARGS", { message: "style 需要 selector 或 idx" });
      const cs = viewOf(el).getComputedStyle(el);
      const keys = ["display", "visibility", "position", "color", "background-color", "font-size", "font-weight", "width", "height", "opacity", "overflow", "z-index"];
      return cut(keys.map((k) => k + ": " + cs.getPropertyValue(k)).join("\n"));
    }
    if (a.kind === "outline") return cut(renumber().join("\n"));
    if (a.kind === "count") {
      if (!a.selector) throw fail("E_TOOL_ARGS", { message: "count 需要 selector" });
      return cut("匹配 " + deepAll(d, String(a.selector), [], 100000).length + " 个");
    }
    throw fail("E_TOOL_ARGS", { message: "不认识的 query kind：" + a.kind });
  };
}
