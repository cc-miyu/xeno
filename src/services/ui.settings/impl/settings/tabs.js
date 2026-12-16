import { ripple, nextFrames } from "../../../../lib/index.js";

const IND_W = 52;

export function createTabs({ el, tabsEl, panes, bodyEl, ind, ctx }) {
  let tab = "keys";
  const moveInd = (name, stretched) => {
    const btn = tabsEl.querySelector('[data-tab="' + name + '"]');
    if (!btn) return;
    const box = tabsEl.getBoundingClientRect();
    const r = btn.getBoundingClientRect();
    if (!r.width) return;
    // 只改 transform：left/width 会触发布局，核显也只能等 CPU 重排。
    const x = r.left - box.left + r.width / 2 - IND_W / 2;
    const sx = (r.width / IND_W) * (stretched ? 1.28 : 1);
    ind.style.transform = "translate3d(" + x + "px,0,0) scaleX(" + sx + ")";
  };
  const showTab = (name, stretched) => {
    const changed = tab !== name;
    tab = name;
    Array.from(tabsEl.querySelectorAll("[data-tab]")).forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    panes.forEach((p) => {
      const on = p.dataset.pane === name;
      p.classList.toggle("on", on);
      if (on && ctx.gpu && el.classList.contains("on")) ctx.gpu.enter(p, "rise", { duration: 220 });
    });
    moveInd(name, stretched);
    if (changed) bodyEl.scrollTop = 0;
  };
  tabsEl.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-tab]");
    if (!b) return;
    ripple(b, e);
    showTab(b.dataset.tab, true);
    nextFrames(() => moveInd(b.dataset.tab, false), 2);
  });
  return { showTab, moveInd, getTab: () => tab };
}
