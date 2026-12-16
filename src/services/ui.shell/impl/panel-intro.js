// 首屏入场与轻交互：交给 ui.gpu 排期，panel.js 不自己拼帧。
import { later } from "../../../core/index.js";
import { frame, cancelFrame } from "../../../lib/index.js";
import { isLowPower } from "./panel-profile.js";
import { wireDockLine, wireTilt, wireRelayText, wirePageLine } from "./panel-chrome.js";
// 这里只做六件小事：错峰入场、鼠标光斑、数字/字符解码、打字机、跑马灯、底栏磁吸放大。
const wired = new WeakSet();
const replays = new WeakMap();

const reduced = (app) => {
  const win = app.ownerDocument.defaultView;
  if (!win) return true;
  return !!(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
};

// 4 核/4GB 以下不把首屏数字、标题一个字一个字地“演”出来：
// 用户要的是打开就看见结果，不是盯着打字机等 700ms。
const cheap = (app) => {
  const win = app.ownerDocument.defaultView;
  return isLowPower(win && win.navigator);
};

function wireHero(app) {
  const hero = app.querySelector("[data-spotlight]");
  if (!hero || reduced(app)) return;
  let raf = 0;
  const paint = (x, y) => {
    const r = hero.getBoundingClientRect();
    const px = Math.max(0, Math.min(100, (x - r.left) / Math.max(1, r.width) * 100));
    const py = Math.max(0, Math.min(100, (y - r.top) / Math.max(1, r.height) * 100));
    // 光斑层只用 transform 跟手：不写 left/top，移动期不留一次布局。
    // 视觉上仍是“光斑落在指针下”，重绘和位移都交给合成。
    hero.style.setProperty("--gx", ((px - 50) / 100 * r.width).toFixed(1) + "px");
    hero.style.setProperty("--gy", ((py - 50) / 100 * r.height).toFixed(1) + "px");
  };
  hero.addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = frame(() => {
      raf = 0;
      paint(e.clientX, e.clientY);
    });
  }, { passive: true });
  hero.addEventListener("pointerleave", () => {
    if (raf) { cancelFrame(raf); raf = 0; }
    hero.style.setProperty("--gx", "0px");
    hero.style.setProperty("--gy", "0px");

  }, { passive: true });
}

function wireDock(app) {
  const dock = app.querySelector(".dock");
  if (!dock || reduced(app)) return;
  const btns = Array.from(dock.querySelectorAll(".dock-btn"));
  if (!btns.length) return;
  let raf = 0;
  // 按钮位置在一次悬停里不会变。每帧读两次 getBoundingClientRect 会逼浏览器
  // 先结算布局；改成进入坞时量一次，滑动过程只做算术。
  let rects = [];
  const measure = () => {
    rects = btns.map((btn) => {
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2 };
    });
  };
  const paint = (x) => {
    if (!rects.length) measure();
    btns.forEach((btn, i) => {
      const r = rects[i];
      const d = Math.abs(x - r.x);
      const s = Math.max(1, 1.16 - d / 190);
      btn.style.setProperty("--dock-s", s.toFixed(3));
      btn.style.setProperty("--dock-y", (-(s - 1) * 14).toFixed(1) + "px");
    });
  };
  dock.addEventListener("pointerenter", measure, { passive: true });
  dock.addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = frame(() => { raf = 0; paint(e.clientX); });
  }, { passive: true });
  dock.addEventListener("pointerleave", () => {
    if (raf) { cancelFrame(raf); raf = 0; }
    btns.forEach((btn) => {
      btn.style.setProperty("--dock-s", "1");
      btn.style.setProperty("--dock-y", "0px");
    });
  }, { passive: true });
}

function wireMagnetic(app) {
  const btn = app.querySelector("[data-magnetic]");
  if (!btn || reduced(app)) return;
  let raf = 0;
  btn.addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = frame(() => {
      raf = 0;
      const r = btn.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) * 0.16;
      const dy = (e.clientY - (r.top + r.height / 2)) * 0.16;
      btn.style.setProperty("--magx", Math.max(-7, Math.min(7, dx)).toFixed(1) + "px");
      btn.style.setProperty("--magy", Math.max(-6, Math.min(6, dy)).toFixed(1) + "px");
    });
  }, { passive: true });
  btn.addEventListener("pointerleave", () => {
    btn.style.setProperty("--magx", "0px");
    btn.style.setProperty("--magy", "0px");
  }, { passive: true });
}

function wireTypewriter(app) {
  const h = app.querySelector("[data-typewriter]");
  const out = h && h.querySelector("[data-type-text]");
  if (!h || !out) return null;
  const full = h.getAttribute("aria-label") || "";
  if (reduced(app)) { out.textContent = full; h.classList.add("done"); return null; }
  const gap = cheap(app) ? 16 : 38;
  let t0 = 0;
  let run = 0;
  let shown = -1;
  const tick = () => {
    const id = run;
    const n = Math.min(full.length, Math.floor((Date.now() - t0) / gap));
    if (n !== shown) { out.textContent = full.slice(0, n); shown = n; }
    if (n >= full.length) { h.classList.add("done"); return; }
    if (id === run) frame(tick);
  };
  const play = () => {
    run += 1;
    t0 = Date.now();
    out.textContent = "";
    shown = -1;
    h.classList.remove("done");
    tick();
  };
  later(260, play);
  return play;
}

function wireMarquee(app) {
  const clip = app.querySelector("[data-marq]");
  const track = app.querySelector("[data-marq-track]");
  if (!clip || !track || reduced(app)) return;
  const go = () => {
    // 两份内容同宽；走完第一份的宽度，第二份刚好接在开头。
    const half = track.scrollWidth / 2;
    const dist = Math.max(0, half - clip.clientWidth);
    if (dist < 4) return;
    track.style.setProperty("--marq", dist.toFixed(1) + "px");
    track.classList.add("run");
  };
  later(120, go);
}

function wireCount(app) {
  const nums = Array.from(app.querySelectorAll("[data-count]"));
  if (!nums.length) return null;
  const final = nums.map((n) => Number(n.dataset.count) || 0);
  if (reduced(app)) { nums.forEach((n, i) => { n.textContent = String(final[i]); }); return null; }
  const dur = cheap(app) ? 420 : 720;
  let run = 0;
  const last = nums.map(() => -1);
  const play = () => {
    run += 1;
    const id = run;
    const t0 = Date.now();
    last.fill(-1);
    const tick = () => {
      if (id !== run) return;
      const p = Math.min(1, (Date.now() - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      nums.forEach((n, i) => { const v = Math.round(final[i] * eased); if (v !== last[i]) { n.textContent = String(v); last[i] = v; } });
      if (p < 1) frame(tick);
    };
    frame(tick);
  };
  play();
  return play;
}

function wireScramble(app) {
  const el = app.querySelector("[data-scramble]");
  if (!el || reduced(app)) return null;
  const text = el.textContent || "";
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/";
  let step = 0;
  let run = 0;
  const play = () => {
    run += 1;
    const id = run;
    step = 0;
    const spin = () => {
      if (id !== run) return;
      if (step >= 12) { el.textContent = text; return; }
      step += 1;
      el.textContent = Array.from(text, (ch, i) => {
        if (ch === " " || i < (step - 4)) return ch;
        return chars[Math.floor(Math.random() * chars.length)];
      }).join("");
      later(55, spin);
    };
    spin();
  };
  play();
  return play;
}



// 页脚的 MOTION · 21 是官方页入口：开一个新标签看 21 个动效，
// 不把 60KB 展厅塞进侧栏的常驻 DOM。没有 tabs API 时退回 window.open。
export function wireMotionOpen(app) {
  const btn = app.querySelector("[data-motion-open]");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const win = app.ownerDocument.defaultView;
    const api = win && win.browser;
    const url = api && api.runtime && api.runtime.getURL ? api.runtime.getURL("motion.html") : "motion.html";
    if (api && api.tabs && api.tabs.create) api.tabs.create({ url });
    else win.open(url, "_blank");
  });
}

// 17 Liquid Glass · 选中指示器从旧位置滑到新位置，只用 transform 和宽度
function wire(app) {
  if (wired.has(app)) return replays.get(app) || null;
  wired.add(app);
  wireDock(app);
  wireDockLine(app);
  wireTilt(app);
  wireMagnetic(app);
  wireHero(app);
  wireMotionOpen(app);
  const replay = {
    type: wireTypewriter(app),
    count: wireCount(app),
    scramble: wireScramble(app),
  };
  wireMarquee(app);
  replays.set(app, replay);
  return replay;
}

export function introWhenVisible(gpu, app) {
  const doc = app.ownerDocument;
  // 先跑一次：侧栏可能是可见加载的，不能等 visibility 事件。
  intro(gpu, app);
  const replay = wire(app);
  // 再补一次：Firefox 侧栏如果先预加载在后台，等真正展开时重播首屏的一次性动画。
  let last = doc.visibilityState;
  // 侧栏被收起时，跑马灯和首屏光束全部暂停；再展开时从原进度继续。
  // 这不是删动画，只是不把不可见帧交给 CPU/合成器。
  const syncVisible = () => app.classList.toggle("anim-offscreen", doc.visibilityState === "hidden");
  syncVisible();
  doc.addEventListener("visibilitychange", () => {
    syncVisible();
    if (last === "hidden" && doc.visibilityState !== "hidden") {
      intro(gpu, app);
      if (replay) {
        if (replay.type) replay.type();
        if (replay.count) replay.count();
        if (replay.scramble) replay.scramble();
      }
    }
    last = doc.visibilityState;
  });
}

// 顶栏那行本机通道：端口只从契约来，markup 里不留第二份字面量。
export function intro(gpu, app) {
  if (!gpu || reduced(app)) return;
  const top = app.querySelector(".top");
  const nav = app.querySelector(".nav");
  const dock = app.querySelector(".composer");
  const welcome = app.querySelector("[data-welcome]");
  wirePageLine(app);
  wireRelayText(app);
  const fast = cheap(app) || (gpu.profile && gpu.profile().low);
  gpu.stagger([top, nav].filter(Boolean), "chrome", { step: fast ? 18 : 70 });
  if (dock) gpu.enter(dock, "dock", { delay: fast ? 0 : 140 });
  if (welcome) gpu.stagger(Array.from(welcome.children), "rise", { step: fast ? 16 : 55, delay: fast ? 0 : 80 });
}


// 首屏那条“当前页”：只填真实读到的标签，读不到就保持隐藏，不编。