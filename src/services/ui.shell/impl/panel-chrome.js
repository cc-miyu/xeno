// 首屏的装饰接线：停靠指示器、卡片微位移、本机端口那行、当前页那行。
// 它们只碰 DOM 呈现、不参与 intro 的主时序，留在 panel-intro 里只会把
// 那个文件越滚越胖（300 行是硬线）。
import { isLowPower } from "./panel-profile.js";
import { later } from "../../../core/index.js";
import { frame, cancelFrame } from "../../../lib/index.js";

const reduced = (app) => isLowPower(app) || (app.ownerDocument.defaultView &&
  app.ownerDocument.defaultView.matchMedia &&
  app.ownerDocument.defaultView.matchMedia("(prefers-reduced-motion: reduce)").matches);

function wireDockLine(app) {
  const dock = app.querySelector("[data-quick-dock]");
  if (!dock || reduced(app)) return;
  const line = document.createElement("span");
  line.className = "dock-line";
  line.setAttribute("aria-hidden", "true");
  dock.appendChild(line);
  const place = (smooth) => {
    const on = dock.querySelector(".dock-btn.on");
    if (!on) return;
    if (!smooth) line.style.transition = "none";
    // 只写 transform：宽度由 CSS 100% 定，用 scaleX 表达选中项的宽度占比，
    // 这样过渡不会碰布局属性，也不会每帧重排。
    const turn = on.offsetWidth / Math.max(1, dock.offsetWidth);
    line.style.transform = "translate3d(" + on.offsetLeft + "px,0,0) scaleX(" + turn.toFixed(4) + ")";
    if (!smooth) { line.offsetWidth; line.style.transition = ""; }
  };
  place(false);
  dock.addEventListener("click", () => later(0, () => place(true)), { passive: true });
  const win = app.ownerDocument.defaultView;
  if (win) win.addEventListener("resize", () => place(false), { passive: true });
}

// 06 3D Tilt · 只给首屏公开的那张卡，幅度 ±4°，移开立刻归零
function wireTilt(app) {
  const deck = app.querySelector("[data-action-deck]");
  const card = deck && deck.querySelector('[data-slot="0"]');
  if (!card || reduced(app)) return;
  let raf = 0;
  card.addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = frame(() => {
      raf = 0;
      const r = card.getBoundingClientRect();
      const ty = ((e.clientX - (r.left + r.width / 2)) / Math.max(1, r.width)) * 6;
      const tx = -((e.clientY - (r.top + r.height / 2)) / Math.max(1, r.height)) * 4;
      // 只做平面位移，不做 3D 旋转：HD610 每多一层 rotateX/rotateY 就是一份
      // 合成层和一次矩阵运算，肉眼看不出差别，代价却是实打实的。
      card.style.setProperty("--tilt-x", (Math.max(-4, Math.min(4, tx)) * 1.1).toFixed(2) + "px");
      card.style.setProperty("--tilt-y", (Math.max(-6, Math.min(6, ty)) * 1.1).toFixed(2) + "px");
    });
  }, { passive: true });
  card.addEventListener("pointerleave", () => {
    // 移开时可能还有一个已排队的帧在跑，它会把刚归零的值又写回去。
    cancelFrame(raf);
    raf = 0;
    card.style.setProperty("--tilt-x", "0px");
    card.style.setProperty("--tilt-y", "0px");
  }, { passive: true });
}


function wireRelayText(app) {
  const meta = app.querySelector("[data-relay-meta]");
  const slot = app.querySelector("[data-relay-text]");
  const port = Number(typeof __RELAY_PORT__ !== "undefined" ? __RELAY_PORT__ : 0) || 0; // 构建期从 contracts/relay.json 注入；源码直跑时退化成 0
  if (!meta || !slot || !port) return;
  const paint = (n) => { slot.textContent = "127.0.0.1:" + n; };
  paint(port);
  meta.setAttribute("aria-label", "本机通道 " + slot.textContent);
}


function wirePageLine(app) {
  const line = app.querySelector("[data-page-line]");
  if (!line) return;
  const win = app.ownerDocument.defaultView;
  const api = win && win.browser;
  if (!api || !api.tabs) return;
  const title = line.querySelector("[data-page-title]");
  const meta = line.querySelector("[data-page-meta]");
  const put = (rows) => {
    const tab = Array.isArray(rows) ? rows[0] : null;
    if (!tab || !tab.title) return;
    if (title) title.textContent = tab.title;
    if (meta) {
      let host = "";
      try { host = tab.url ? new URL(tab.url).hostname : ""; } catch (_) { host = ""; }
      meta.textContent = host ? " · " + host : "";
    }
    line.hidden = false;
  };
  // best-effort：拿不到当前标签就只是页脚那一行不显示，不该拖累整个首屏。
  const refresh = () => {
    // best-effort：同步抛错只影响页脚那一行。
    try {
      const out = api.tabs.query({ active: true, currentWindow: true });
      out.then(put, () => {});
    } catch (_) { /* best-effort：见上 */ }
  };
  // 切标签、标签标题变了，页脚那行要跟着变；否则它永远停在打开侧栏那一刻。
  const onUpdated = (id, info) => { if (info.title) refresh(); };
  // best-effort：没有事件权限就退化成单次查询。
  try {
    api.tabs.onActivated.addListener(refresh);
    api.tabs.onUpdated.addListener(onUpdated);
  } catch (_) { /* best-effort：见上 */ }
  // 不手动摘监听：侧栏页面一销毁，闭包和 listener 跟着死，不会跨页面留着。
  refresh();
}

export { wireDockLine, wireTilt, wireRelayText, wirePageLine };
