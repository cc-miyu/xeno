import { ripple } from "../../../lib/index.js";

const canPress = (el) => el && el.nodeType === 1 && !el.hasAttribute("disabled");
const pickPress = (root, e) => {
  let el = e.target;
  while (el && el !== root) {
    if (el.nodeType === 1 && (el.tagName === "BUTTON" || el.classList.contains("row2"))) return el;
    el = el.parentNode;
  }
  return null;
};

export function createBindPress({ press, release }) {
  return function bindPress(root) {
    let pressed = null;
    const up = () => {
      const el = pressed;
      pressed = null;
      if (el) release(el);
    };
    root.addEventListener("pointerdown", (e) => {
      const el = pickPress(root, e);
      if (!canPress(el) || e.button !== 0) return;
      if (pressed && pressed !== el) up();
      pressed = el;
      ripple(el, e);
      press(el);
    }, true);
    root.addEventListener("pointerup", up, true);
    root.addEventListener("pointercancel", up, true);
    // pointerleave 的 target 是 root，pickPress 找不到按钮；必须记住
    // 当前按下的元素，否则拖出按钮再松手会把 hold 动画永久留下。
    root.addEventListener("pointerleave", up, true);
  };
}
