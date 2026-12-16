import { fail } from "../../../core/index.js";
import { isActionable } from "./read.js";
import { blocked } from "./actions-common.js";
import { createPress } from "./actions-press.js";
import { createType } from "./actions-write.js";

// 编辑动作族：往里写字、按键盘、勾选、拖拽、提交、滚动。
// 与指针族分开成两个装配点：一族改了不该动另一族的预算和审查面。
export function createEditActions(dom, withDiff) {
  const { d, w, targetOf, setValue, pickOption, LABEL, viewOf } = dom;

  function check(args, want) {
    const el = targetOf(args);
    if (el.tagName !== "INPUT" || !["checkbox", "radio"].includes(String(el.type || ""))) throw fail("E_TOOL_FAIL", { message: "这不是 checkbox/radio" });
    // disabled 控件的 el.click() 是规范级 no-op；不先拦住就会回“勾上了”的假成功。
    if (!isActionable(el)) throw blocked(el);
    // 单选框没有“取消”语义：勾上 ok，试图取消会静默点成别的选项，应该明确拒绝。
    if (!want && String(el.type || "") === "radio" && el.checked) {
      throw fail("E_TOOL_FAIL", { message: "单选框不能取消；要换选项请直接勾另一个 radio" });
    }
    if (!!el.checked !== !!want) el.click();
    return (want ? "勾上了 " : "取消了 ") + JSON.stringify(LABEL(el) || el.name || "这个选项");
  }

  async function drag(args) {
    const from = targetOf(args);
    // 拖拽目标也走 targetOf：to_idx / to_selector 只有一个定位入口。
    let to = args.to_idx ? targetOf({ idx: args.to_idx }) : (args.to_selector ? targetOf({ selector: String(args.to_selector) }) : null);
    if (!to) throw fail("E_TOOL_ARGS", { message: "drag 需要 to_idx 或 to_selector" });
    if (!isActionable(to)) throw blocked(to);
    const dt = new (viewOf(from).DataTransfer || w.DataTransfer)();
    const event = (el, type) => el.dispatchEvent(new (viewOf(el)).DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    event(from, "dragstart");
    event(to, "dragenter");
    event(to, "dragover");
    event(to, "drop");
    event(from, "dragend");
    return "从 " + JSON.stringify(LABEL(from) || "起点") + " 拖到 " + JSON.stringify(LABEL(to) || "终点");
  }

  function submit(args, want) {
    const el = targetOf(args);
    const form = el.closest("form");
    if (!form) throw fail("E_TOOL_FAIL", { message: "这个元素不在表单里" });
    if (want === "reset") { form.reset(); return "重置了表单"; }
    if (typeof form.requestSubmit === "function") form.requestSubmit(); else form.submit();
    return "提交了表单";
  }

  // 写字在写字族（actions-write.js）：它要判"目标是框吗、要不要走可信通道、填完怎么验"。
  const type = createType(dom, withDiff);

  function scroll(args) {
    const dir = String(args.direction || "down");
    const pages = Number(args.pages) > 0 ? Number(args.pages) : 1;
    const step = w.innerHeight * 0.9 * pages;
    if (dir === "top") w.scrollTo({ top: 0, behavior: "instant" });
    else if (dir === "bottom") w.scrollTo({ top: 1e9, behavior: "instant" });
    else w.scrollBy({ top: dir === "up" ? -step : step, behavior: "instant" });
    const atEnd = Math.abs(w.scrollY + w.innerHeight - d.body.scrollHeight) < 8;
    return (dir === "down" && atEnd ? "到头了，下面没有了" : "滚了 " + pages + " 屏") + "（y=" + Math.round(w.scrollY) + "）";
  }

  // 按键单独一族：装配点上只挂一个名字，实现和判据在 actions-press.js。
  const press = createPress({ d, w, withDiff });

  return { check, drag, submit, type, press, scroll };
}
