import { later } from "../../../core/index.js";
import { createPaletteBuild } from "./palette-build.js";

function createPaletteFilter({ input, empty, state, getItems, markActive }) {
  return function filter() {
    const q = String(input.value || "").trim().toLowerCase();
    state.shown = [];
    const items = getItems();
    state.nodes.forEach((n, i) => {
      const item = items[i];
      const hit = !q || (item.label + " " + (item.group || "") + " " + (item.hint || "") + " " + (item.id || "")).toLowerCase().includes(q);
      n.hidden = !hit;
      if (hit) state.shown.push({ item, el: n });
    });
    state.heads.forEach((h) => {
      h.el.hidden = !state.shown.some((x) => (x.item.group || "") === h.name);
    });
    if (empty) empty.hidden = !!state.shown.length;
    state.active = Math.min(state.active, Math.max(0, state.shown.length - 1));
    markActive();
  };
}

// 全局快捷面板：搜索、键盘选择、动作执行都在这一处收口。
// 采用 combobox + listbox 的焦点模型：焦点始终留在输入框，方向键只移动
// aria-activedescendant；关闭后焦点还给打开者，Tab 走浏览器默认顺序。
export function createPalette({ app, gpu }) {
  const root = app.querySelector("[data-palette]");
  if (!root) return null;
  const doc = app.ownerDocument;
  const card = root.querySelector(".palette-card");
  const backdrop = root.querySelector("[data-palette-backdrop]");
  const input = root.querySelector("[data-palette-input]");
  const list = root.querySelector("[data-palette-list]");
  const empty = root.querySelector("[data-palette-empty]");
  const closeBtn = root.querySelector("[data-palette-close]");
  const countEl = root.querySelector("[data-palette-count]");
  const S = { items: [], shown: [], nodes: [], heads: [], active: 0, activeEl: null, open: false, opener: null, builtKey: "" };
  const lowPower = () => !!(gpu && gpu.profile && gpu.profile().low);
  const idOf = (i) => "palette-opt-" + i;

  const markActive = () => {
    if (S.activeEl) {
      S.activeEl.classList.remove("on");
      S.activeEl.setAttribute("aria-selected", "false");
    }
    S.activeEl = (S.shown[S.active] && S.shown[S.active].el) || null;
    if (S.activeEl) {
      S.activeEl.classList.add("on");
      S.activeEl.setAttribute("aria-selected", "true");
      input.setAttribute("aria-activedescendant", S.activeEl.id);
      if (!root.hidden && S.activeEl.scrollIntoView) S.activeEl.scrollIntoView({ block: "nearest" });
    } else {
      input.removeAttribute("aria-activedescendant");
    }
    if (countEl) countEl.textContent = S.shown.length + (S.shown.length === S.items.length ? " 个" : "/" + S.items.length + " 个");
  };

  const close = () => {
    if (!S.open) return;
    S.open = false;
    root.classList.remove("on");
    input.removeAttribute("aria-activedescendant");
    input.value = "";
    if (S.opener && S.opener.focus) S.opener.focus();
    if (gpu && card) gpu.exit(card, "paletteOut", { onDone: () => { if (!S.open) root.hidden = true; } });
    if (gpu && backdrop) {
      if (lowPower()) backdrop.style.opacity = "0";
      else gpu.exit(backdrop, "fadeOut");
    }
    later(200, () => { if (!S.open) root.hidden = true; });
  };

  const runItem = (item) => {
    if (!item) return;
    close();
    try {
      const r = item.run && item.run();
      if (r && typeof r.catch === "function") r.catch(() => {});
    } catch { /* best-effort：动作自己的错误由动作展示，面板不吞事件 */ }
  };
  const build = createPaletteBuild({
    doc, list, idOf, state: S, getItems: () => S.items, onRun: (item) => runItem(item),
    setActiveEl: (v) => { S.activeEl = v; },
  });
  const filter = createPaletteFilter({
    input, empty, state: S, getItems: () => S.items, markActive,
  });
  const run = (i) => runItem(S.shown[i] && S.shown[i].item);

  const onKey = (e) => {
    if (!S.open) return;
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!S.shown.length) return;
      S.active = (S.active + (e.key === "ArrowDown" ? 1 : -1) + S.shown.length) % S.shown.length;
      markActive();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      run(S.active);
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") e.stopPropagation();
  };

  const show = (next, from) => {
    S.items = (next || []).filter((it) => it && it.label);
    S.opener = from || doc.activeElement;
    S.open = true;
    S.active = 0;
    build();
    input.value = "";
    filter();
    root.hidden = false;
    root.setAttribute("aria-hidden", "false");
    root.classList.add("on");
    if (gpu && card) gpu.enter(card, "palette");
    // 低配机不把整屏背板做成 220ms 的 alpha 层：背板直接落位，卡片滑入。
    if (gpu && backdrop) {
      if (lowPower()) backdrop.style.opacity = "1";
      else gpu.enter(backdrop, "fade");
    }
    input.focus({ preventScroll: true });
  };

  input.addEventListener("input", filter);
  input.addEventListener("keydown", onKey);
  // Esc 必须绑在文档上：焦点在关闭按钮时，输入框的监听收不到。
  doc.addEventListener("keydown", (e) => {
    if (!S.open || e.key !== "Escape") return;
    e.preventDefault();
    close();
  });
  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", close);

  return {
    open: show,
    close,
    isOpen: () => S.open,
    toggle: (next, from) => (S.open ? close() : show(next, from)),
  };
}
