import { fail } from "../../../core/index.js";
import { isActionable, isEditHost, isEditable } from "./read.js";
import { rank, decide, norm } from "./score.js";

// 编辑动作族的共用件：判定"这是不是编辑主机"、读写框里的字、按名字找框、
// 以及两族都要用的"点不动就说点不动"。指针族和编辑族都从这里取，
// 不再让任何一族在别的族的装配点里找工具。

// 点不动就说点不动。disabled 的 el.click() 是规范级 no-op，以前这里
// 无条件返回“点了”，等于把假回执交给模型，后面每一步都踩空。
export const blocked = (el) => fail("E_TOOL_FAIL", { message: "禁用：" + (el.tagName || "").toLowerCase(), retryable: false });

// 填完给下一步的句柄：read 按 cursor 分页，按钮那行常不在模型看到的一段里，编号本身是全量的。
export function submitHandle(dom, el) {
  let up = el.parentElement;
  for (let i = 0; i < 4 && up; i += 1) {
    const btn = up.querySelector("button, [type=submit], input[type=submit]");
    if (btn && btn !== el && isActionable(btn)) {
      const id = dom.BY_EL.get(btn);
      if (id) return "，或 click " + id;
    }
    up = up.parentElement;
  }
  return "";
}

// 编辑主机判定走 read.js 的 isEditHost：与 dom-walk 的 pickable、dom-index 的 editbox 同一口径。
export function isBox(el) {
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || isEditHost(el);
}

// 一个框里现在是什么字。contenteditable 没有 value，只有 textContent。
// 返回 string | null。null 只表示"这次读失败"，不表示空——空是 ""。
// 把读失败说成空，回执就会谎报"框已清空""没东西可发"，那比不报更糟。
export function boxText(el) {
  try {
    if (!el) return "";
    if (isEditable(el)) return String(el.textContent || "");
    return /^(INPUT|TEXTAREA)$/.test(el.tagName) ? String(el.value || "") : "";
  } catch (e) { return null; }
}

// submit 回执只报事实：Bing、Google 搜完会把关键词留在框里，拿“框是否清空”当判据
// 会把成功说成“没发出去”。内容脚本在导航时会被卸载，等不到地址变化，所以只报看到的东西。
export function submitSaid(el, secret, text) {
  const now = boxText(el);
  if (now === null) return "\n（回车按了；框里现在读不到，拿不到不等于没发出去；需要确认页面结果再 read）";
  return now
    ? "\n（回车按了；框里还有字不代表没发出去，很多站点搜完会保留关键词；输入和提交已完成，要看结果再 read）"
    : "\n（「" + (secret ? "••••••" : String(text).slice(0, 20)) + "」发出去了，框已清空）";
}

// 三态回执：有字 / 空 / 读不到。"读不到"绝不能混进"空"，否则回执会谎报。
export const boxSaid = (v, has, empty, nul) => (v === null ? nul : v ? has : empty);

// 填字只落编辑元素：描述定位可能落到按钮上，静默填进去等于给假回执。
export function editTarget(el) {
  if (isBox(el)) return el;
  const own = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("title") || el.name || el.tagName.toLowerCase();
  throw fail("E_TOOL_FAIL", { message: "「" + own + "」不是输入框；要点的用 click" });
}

// 不给目标时只认“页面上唯一那个框”。多框就说清楚有几个，绝不猜第一个。
export function soleBox(dom) {
  const boxes = dom.collect().filter(isBox);
  if (boxes.length === 1) return boxes[0];
  throw fail("E_TOOL_ARGS", {
    message: boxes.length
      ? "这一页有 " + boxes.length + " 个可填的框，用编号或 --by_text 指定"
      : "这一页没有可填的框",
  });
}

// 同一个描述常同时命中按钮和输入框：GitHub 搜索的按钮和框都叫 Search or jump to。
// 填字先在同名候选里找真能填的；池子只有一份（dom.collect），不再自己拼第二套选择器，
// 否则同一个"这一页有哪些框"会有两个答案。
// 名字口径和 by_text 完全一致：同一个 LABEL、同一个 norm、同一个打分器。
export function boxNear(dom, text) {
  const pool = dom.collect().filter(isBox);
  const verdict = decide(rank(pool.map((el) => ({ el, name: norm(dom.LABEL(el)) })), norm(text)));
  return verdict.kind === "hit" ? verdict.row.el : null;
}
