import { fail, safeCall } from "../../../core/index.js";
import { isEditable } from "./read.js";

export function createEventTools({ w, viewOf }) {
  function fire(el, type, extra) {
    const v = viewOf(el);
    const r = el.getBoundingClientRect();
    const base = Object.assign({
      bubbles: true, cancelable: true, composed: true,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
      button: 0, buttons: 1, view: v,
    }, extra || {});
    const Ctor = /^pointer/.test(type) && v.PointerEvent ? v.PointerEvent : v.MouseEvent;
    safeCall(() => el.dispatchEvent(new Ctor(type, base)));
  }

  const setValue = (el, v) => {
    if (isEditable(el)) {
      el.textContent = v;
    } else if (el.tagName === "TEXTAREA") {
      const desc = Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, "value");
      if (desc && desc.set) desc.set.call(el, v); else el.value = v;
    } else if (el.tagName === "INPUT") {
      const desc = Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, "value");
      if (desc && desc.set) desc.set.call(el, v); else el.value = v;
    } else {
      el.value = v;
    }
    el.dispatchEvent(new w.Event("input", { bubbles: true }));
    el.dispatchEvent(new w.Event("change", { bubbles: true }));
  };

  function pickOption(el, want) {
    const text = String(want == null ? "" : want).trim();
    const opt = Array.from(el.options).find((o) => (o.textContent || "").trim() === text || o.value === text);
    if (!opt) throw fail("E_TOOL_FAIL", { message: "下拉框里没有「" + text + "」，选项有：" + Array.from(el.options).map((o) => o.textContent.trim()).slice(0, 8).join(" / ") });
    el.value = opt.value;
    el.dispatchEvent(new (viewOf(el).Event)("change", { bubbles: true }));
    return text;
  }

  return { fire, setValue, pickOption };
}
