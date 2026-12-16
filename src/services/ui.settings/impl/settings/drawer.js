import { later, cancelLater, safeCall } from "../../../../core/index.js";
import { glide, nextFrames } from "../../../../lib/index.js";

export function createDrawer({ el, q, ctx, fills, startReveal, moveInd, getTab }) {
  let closing = false;
  let closeTimer = 0;
  let returnTo = null;
  const open = (state) => {
    closing = false;
    if (!el.classList.contains("on")) returnTo = el.ownerDocument.activeElement;
    if (closeTimer) { cancelLater(closeTimer); closeTimer = 0; }
    fills(state);
    startReveal();
    el.classList.remove("closing");
    el.style.setProperty("--dy", "0px");
    el.style.setProperty("--squash", "0");
    el.classList.add("on");
    if (ctx.gpu) ctx.gpu.enter(el, "drawer");
    nextFrames(() => moveInd(getTab(), false), 2);
  };
  const close = () => {
    if (closing || !el.classList.contains("on")) return;
    closing = true;
    el.classList.remove("on");
    el.classList.add("closing");
    if (ctx.gpu) ctx.gpu.exit(el, "drawerOut");
    if (ctx.onClose) ctx.onClose();
    // 设置面板收起后把焦点还给打开它的齿轮/坞按钮，避免焦点落进隐藏层。
    if (returnTo && returnTo.focus) safeCall(() => returnTo.focus({ preventScroll: true }));
    returnTo = null;
    closeTimer = later(200, () => {
      closeTimer = 0;
      el.classList.remove("closing");
      closing = false;
    });
  };
  glide(el, { onClose: () => close() });
  q("[data-close]").addEventListener("click", close);
  el.addEventListener("click", (e) => { if (e.target === el) close(); });
  return { open, close };
}
