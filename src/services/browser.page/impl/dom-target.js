import { fail } from "../../../core/index.js";
import { isShown } from "./read.js";
import { pickable } from "./dom-walk.js";
import { rank, decide, norm } from "./score.js";

// 同一个描述命中多个元素时，记下总数给回执用。
// 以前静默取第一个，模型以为点对了，下一步全部踩空。
const DUPS = new WeakMap();

export function dupNote(el) {
  const n = DUPS.get(el) || 0;
  return n > 1 ? "（同一描述命中 " + n + " 个，这次用了第 1 个；要换目标用 nth 或编号）" : "";
}

// 记下这次是按哪种强度命中的，回执要说清楚，别让调用方以为“完全一致”。
const MATCH = new WeakMap();
export function matchNote(el) {
  const how = MATCH.get(el);
  return how && how !== "名字完全一致" ? "（" + how + "）" : "";
}
export function createTarget({ d, deepAll, collect, find, candidates, LABEL }) {
  return function targetOf(args) {
    const a = args || {};
    if (a.idx) return find(a);
    // 一次定位内复用可见性结果：selector / role / by_text 不重复走祖先链。
    const seen = new WeakMap();
    let list = [];
    if (a.selector) {
      try { list = deepAll(d, String(a.selector), [], 80).filter((el) => isShown(el, true, seen)); } catch (e) { list = []; }
      if (!list.length) throw fail("E_PAGE_GONE", { message: "选择器没找到可见元素：" + a.selector + "。" + candidates() });
    } else if (a.role) {
      list = collect(seen).filter((x) => (x.getAttribute("role") || "") === String(a.role));
      if (!list.length) throw fail("E_PAGE_GONE", { message: "没有 role=" + a.role + " 的可操作元素。" + candidates() });
    } else if (a.by_text) {
      // 全量打分，不串行短路："这个元素有多像"五个维度一次算完，再比谁高。
      // 以前这里是四层：拼串 includes → 精确同名优先 → 池外补扫 div → 报错前再扫一遍。
      // 四层都在回答同一个问题"这个元素的可用名字是什么"，答案不一致时互相盖住，
      // 于是既有"点了链接而不是按钮"，也有"明明在页面上却说没有"。
      const want = norm(a.by_text);
      const pool = collect(seen);
      const rows = rank(pool.map((x) => ({ el: x, name: norm(LABEL(x, seen)) })), want);
      const verdict = decide(rows);
      if (verdict.kind === "none") {
        // 没命中要说清是哪一种"没命中"，四种原因四种下一步：
        // 不可见 → 先展开；不在池里但伪装成按钮 → 用坐标点或补 role；
        // 真没有 → 换描述；池子满了 → 用编号。
        // 归因与候选池同一个判据（pickable）：池子里有谁，这里就查谁，不另写一套选择器。
        const hid = Array.from(d.querySelectorAll("*"))
          .some((x) => pickable(x) && norm(LABEL(x, seen)).includes(want));
        const fake = !hid && Array.from(d.querySelectorAll("div,span,li"))
          .some((x) => !x.childElementCount && norm(x.textContent) === want);
        throw fail("E_TOOL_FAIL", {
          message: (hid
            ? "有元素的名字含「" + a.by_text + "」，但它现在不可见（隐藏或没展开）"
            : fake
              ? "页面上有文字「" + a.by_text + "」，但它所在的 div/span 不是可操作元素（没有 role、不在链接/按钮里）。"
                + "要么给它补 role=button，要么先 read 拿到坐标后用 click --x/--y 点"
              : "没有名字含「" + a.by_text + "」的可操作元素")
            + "。最高分 " + (rows[0] ? rows[0].score : 0) + "，可操作元素共 " + pool.length + " 个。" + candidates(),
        });
      }
      if (verdict.kind === "ambiguous") {
        // 两个候选分数咬得太近，不替你赌。赌一次点错，代价远大于让你多说一句。
        throw fail("E_TOOL_FAIL", {
          message: "「" + a.by_text + "」同时像 " + verdict.rows.length + " 个元素，第 1 名只高出 " + verdict.gap + " 分，分不开："
            + verdict.rows.map((r, i) => "\n  " + (i + 1) + ". " + (r.name || "(无名)") + " · " + r.score + " 分（" + r.why.join("+") + "）").join("")
            + "\n换更具体的描述，或先 read 拿到编号后用 --idx。",
        });
      }
      list = [verdict.row.el];
      // 回执要带确信度：擦边命中和完全一致在分数上差 5 倍，
      // 但回执原文一样的话，人（和模型）会当成同一件事。
      MATCH.set(verdict.row.el, verdict.row.why.join("+") + " · " + verdict.row.score + " 分"
        + (verdict.confidence === "fuzzy" ? " · 擦边过的（第 2 名差 " + verdict.gap + " 分，建议换成更具体的描述）" : ""));
      if (verdict.count > 1) DUPS.set(verdict.row.el, verdict.count);
    }
    if (!list.length) throw fail("E_PAGE_GONE", { message: "没给定位：idx / selector / by_text / role 至少给一个" });
    // nth 只能是正整数；小数先取整，避免 list[0.5] 取空后误报“元素没了”。
    const asked = Number(a.nth);
    const nth = Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : 1);
    if (nth > list.length) throw fail("E_PAGE_GONE", {
      message: "要第 " + nth + " 个，但只找到 " + list.length + " 个可见元素：" + candidates(),
    });
    const el = list[nth - 1];
    if (list.length > 1) DUPS.set(el, list.length);
    return el;
  };
}
