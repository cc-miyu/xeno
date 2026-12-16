// 底栏只记“最近用过的动作”，不做第二个导航状态机。
// 点击把胶囊滑过去；读页面 / 标签 / 搜索只填输入框，不替用户发送。
import { frame } from "../../../lib/index.js";

export function wireQuickDock({ app, inputEl, autosizeInput, prewarm, isBusy, closePalette }) {
  const els = Array.from(app.querySelectorAll("[data-quick]"));
  const byPrompt = new Map(els.filter((el) => el.dataset.quickPrompt).map((el) => [el.dataset.quickPrompt, el]));
  const setQuick = (next) => {
    const i = els.indexOf(next);
    if (i < 0) return;
    els.forEach((el, j) => {
      const on = j === i;
      el.classList.toggle("on", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
    });
  };
  const deck = app.querySelector("[data-action-deck]");
  const deckCards = deck ? Array.from(deck.querySelectorAll("[data-deck-index]")) : [];
  // 首屏三张动作卡也走同一套槽位：中间展开，上下各一张标题胶囊。
  // 槽位只改 data-slot，位置和裁切全部由 CSS 的 transform / clip-path 接管，
  // 不测量、不写高度、不触发整块重排。
  const setDeck = (i) => {
    if (!deckCards.length) return;
    const n = deckCards.length;
    const next = (i + 1) % n;
    deckCards.forEach((card, j) => {
      const slot = j === i ? "0" : (j === next ? "1" : "-1");
      card.dataset.slot = slot;
      card.setAttribute("aria-expanded", slot === "0" ? "true" : "false");
      const body = card.querySelector(".deck-body");
      if (body) body.setAttribute("aria-hidden", slot === "0" ? "false" : "true");
    });
  };
  // 卡片追光只写到两个百分比变量；radial-gradient 由 CSS 画，
  // 不在 pointermove 里重排或重绘整张卡。
  const wireDeckSpot = (card) => {
    let raf = 0;
    card.addEventListener("pointermove", (e) => {
      if (raf) return;
      raf = frame(() => {
        raf = 0;
        const r = card.getBoundingClientRect();
        const x = Math.max(0, Math.min(100, (e.clientX - r.left) / Math.max(1, r.width) * 100));
        const y = Math.max(0, Math.min(100, (e.clientY - r.top) / Math.max(1, r.height) * 100));
        card.style.setProperty("--cx", x.toFixed(1) + "%");
        card.style.setProperty("--cy", y.toFixed(1) + "%");
      });
    }, { passive: true });
    card.addEventListener("pointerleave", () => {
      card.style.setProperty("--cx", "50%");
      card.style.setProperty("--cy", "50%");
    }, { passive: true });
  };
  deckCards.forEach((card, i) => {
    card.addEventListener("click", () => setDeck(i));
    wireDeckSpot(card);
  });
  if (deckCards.length) setDeck(0);
  // 滚轮只转一张：和点卡片共用同一个 setDeck。280ms 的节流是为了让一次
  // 触控板惯性滚动只走一格，不会把三张卡刷成风车；指到卡片上才接管。
  if (deck && deckCards.length) {
    let wheelAt = 0;
    deck.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaY) < 10) return;
      e.preventDefault();
      const now = Date.now();
      if (now - wheelAt < 280) return;
      wheelAt = now;
      const n = deckCards.length;
      const current = deckCards.findIndex((card) => card.dataset.slot === "0");
      const dir = e.deltaY > 0 ? 1 : -1;
      setDeck(((current < 0 ? 0 : current) + dir + n) % n);
    }, { passive: false });
  }
  els.forEach((el) => {
    el.setAttribute("aria-pressed", el.classList.contains("on") ? "true" : "false");
    el.addEventListener("click", () => setQuick(el));
  });
  // 首屏三个入口与底栏共用同一条 prefill 路径：只落到输入框，不自动发送。
  app.querySelectorAll("[data-welcome-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isBusy()) return;
      inputEl.value = btn.dataset.prompt || "";
      autosizeInput(inputEl);
      inputEl.focus();
      prewarm.schedule();
      setQuick(byPrompt.get(inputEl.value));
    });
  });
  app.querySelectorAll("[data-quick-prompt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isBusy()) return;
      inputEl.value = btn.dataset.quickPrompt || "";
      autosizeInput(inputEl);
      inputEl.focus();
      prewarm.schedule();
    });
  });
  // 命令面板底部停靠栏：动作只填输入框，先关面板再把焦点交给输入框。
  app.querySelectorAll("[data-palette-prompt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (isBusy()) return;
      inputEl.value = btn.dataset.palettePrompt || "";
      autosizeInput(inputEl);
      inputEl.focus();
      prewarm.schedule();
      if (closePalette) closePalette();
    });
  });
}
