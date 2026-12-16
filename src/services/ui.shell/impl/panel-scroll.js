// 09 Parallax + 05 Scrolltelling：消息流一次滚动只读一次布局。
// 背景推几像素、导航底线画阅读进度、跟随按钮判断离底距离，三个消费者
// 共用同一条 scroll -> rAF 总线，不再各自挂监听、各自量 scrollHeight。
import { later, cancelLater, safeCall } from "../../../core/index.js";
import { frame } from "../../../lib/index.js";

export function createScrollBus(streamEl) {
  const subs = new Set();
  let raf = 0;
  const measure = () => {
    const top = streamEl.scrollTop;
    const max = Math.max(0, streamEl.scrollHeight - streamEl.clientHeight);
    return { top, max, away: Math.max(0, max - top) };
  };
  const run = () => {
    raf = 0;
    if (!subs.size) return;
    const m = measure();
    for (const fn of subs) {
      safeCall(fn, m);
    }
  };
  streamEl.addEventListener("scroll", () => {
    if (!raf) raf = frame(run);
  }, { passive: true });
  return {
    on(fn) { subs.add(fn); return () => subs.delete(fn); },
    measure,
  };
}

export function wireScrollEffects(app, gpu, bus) {
  if (gpu && gpu.isReduced && gpu.isReduced()) return;
  const bg = app.querySelector("[data-bg]");
  const line = app.querySelector("[data-read-line]");
  let hotTimer = 0;
  let lastY = "0px";
  // 背景是唯一一层随滚动连续位移的大面积图层。只在滚动期间把它交给合成器，
  // 停下 220ms 就撤销 will-change，不把 390×844 的纹理永久留在 4GB 机器上。
  // 光撤 will-change 不够：内联的 translate3d 本身仍然会让它挂在合成层上，
  // 所以停下来还要把同一位置换回 2D 的 translateY（像素一致，层能被回收）。
  const settle = () => {
    hotTimer = 0;
    if (!bg) return;
    bg.style.willChange = "";
    const flat = "translateY(" + lastY + ") scale(1.04)";
    if (bg.style.transform !== flat) bg.style.transform = flat;
  };
  const wake = () => {
    if (!bg) return;
    if (bg.style.willChange !== "transform") bg.style.willChange = "transform";
    if (hotTimer) cancelLater(hotTimer);
    hotTimer = later(220, settle);
  };
  bus.on((m) => {
    const y = Math.max(-18, Math.min(0, -m.top * 0.035)).toFixed(1) + "px";
    lastY = y;
    const next = "translate3d(0," + y + ",0) scale(1.04)";
    if (bg && bg.style.transform !== next) {
      wake();
      bg.style.transform = next;
    } else if (!bg) {
      app.style.setProperty("--par-y", y);
    }
    const p = (m.max > 0 ? m.top / m.max : 0).toFixed(3);
    if (line) {
      const sx = "scaleX(" + p + ")";
      if (line.style.transform !== sx) line.style.transform = sx;
    } else {
      app.style.setProperty("--read-nav", p);
    }
  });
}

// 跟随最新：用户往上翻就松手，翻过约三行放出「最新」；回到底部自动收起。
// 滚动/滚轮监听全部 passive，不拦页面滚动。
export function createFollow({ streamEl, jumpEl, later, cancelLater, bus }) {
  const ctl = { on: true };
  let timer = 0;
  const hide = () => {
    if (timer) { cancelLater(timer); timer = 0; }
    jumpEl.classList.remove("on");
    jumpEl.setAttribute("aria-hidden", "true");
  };
  const paint = (m) => {
    if (m.away <= 72) return hide();
    jumpEl.classList.add("on");
    jumpEl.setAttribute("aria-hidden", "false");
    if (timer) cancelLater(timer);
    timer = later(2600, () => { timer = 0; hide(); });
  };
  bus.on((m) => {
    if (m.away <= 30) { ctl.on = true; hide(); }
    else { ctl.on = false; paint(m); }
  });
  ctl.jump = () => {
    ctl.on = true;
    streamEl.scrollTop = streamEl.scrollHeight;
    hide();
  };
  streamEl.addEventListener("wheel", (e) => { if (e.deltaY < 0) ctl.on = false; }, { passive: true });
  jumpEl.addEventListener("click", ctl.jump);
  return ctl;
}
