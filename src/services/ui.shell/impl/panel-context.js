import { createClientBus, later, cancelLater } from "../../../core/index.js";
import { createScrollBus, wireScrollEffects, createFollow } from "./panel-scroll.js";

import { createModelPicker } from "./model-picker.js";
import { createPalette } from "./palette.js";
import { introWhenVisible } from "./panel-intro.js";
import { isLowPower, panelLimits } from "./panel-profile.js";

// UI 只认这一张脸：发意图、收视图事件。别让面板直接摸传输层和调度层。
export function connect(port) {
  return createClientBus({
    send: (m) => port.postMessage(m),
    // 返回卸载函数：port 的 addListener 返回 undefined，close() 的清理会永远跳过。
    listen: (fn) => {
      port.onMessage.addListener(fn);
      return () => { if (port.onMessage.removeListener) port.onMessage.removeListener(fn); };
    },
  }, { prefix: "c" });
}

// 输入坞高度只在这里量：toast 贴在它的上沿，textarea 一长高就同步避让。
// 用 ResizeObserver 读真实盒子，不再把 224px 写死在样式里。
export function watchComposerHeight(app, el, win) {
  if (!el) return;
  const put = (h) => { if (h > 0) app.style.setProperty("--composer-h", Math.round(h) + "px"); };
  if (win && typeof win.ResizeObserver === "function") {
    const ro = new win.ResizeObserver((entries) => {
      const box = entries[0] && entries[0].contentRect;
      if (box) put(box.height);
    });
    ro.observe(el);
    return;
  }
  put(el.offsetHeight);
}

// 面板上下文只负责“找到节点、接上总线、建只读组件”，不持有 turn 状态。
export function createPanelContext(env) {
  const app = env.app, gpu = env.gpu, raw = env.port;
  const { push, flip } = env.motion;
  const nav = app.ownerDocument.defaultView && app.ownerDocument.defaultView.navigator;
  // 低功耗判定和首屏装饰共用 panel-profile 的同一口径：4 核/4GB 以下
  // 收紧消息 DOM 与思考缓存，不砍模型、工具或安全确认。
  const lowPower = isLowPower(nav);
  if (lowPower) app.dataset.lowPower = "1";
  const { maxItems: MAX_ITEMS, thinkMax: THINK_MAX } = panelLimits(lowPower);
  const q = (s) => app.querySelector(s);
  const streamEl = q("[data-stream]");
  const innerEl = q(".inner");
  const composerEl = q(".composer");
  const liveEl = q("[data-live-status]");
  const inputEl = q("[data-input]");
  const sendEl = q("[data-send]");
  const jumpEl = q("[data-jump]");
  const dotEl = q("[data-dot]");
  const healthEl = q("[data-health]");
  const toastLayer = q("[data-toast-stack]");
  const pickEl = q("[data-model]");
  const modelPicker = createModelPicker({ root: app, select: pickEl, gpu });
  const verEl = q("[data-version]");
  const gearEl = q("[data-gear]");
  const dockSettings = q("[data-dock-settings]");
  const visionEl = q("[data-vision]");
  const paletteBtn = q("[data-palette-open]");
  const palette = createPalette({ app, gpu });
  let welcomeEl = q("[data-welcome]");
  // 侧栏只会在扩展页里跑；版本号是 manifest 的必填字段。
  const panelVersion = String(browser.runtime.getManifest().version || "dev");
  if (verEl) verEl.textContent = panelVersion;
  const win = app.ownerDocument.defaultView;
  const client = connect(raw);
  const doc = app.ownerDocument;
  const announce = (text) => { if (liveEl) liveEl.textContent = text; };
  introWhenVisible(gpu, app);
  watchComposerHeight(app, composerEl, win);
  const dismissWelcome = () => {
    if (!welcomeEl) return;
    welcomeEl.remove();
    welcomeEl = null;
  };
  const scrollBus = createScrollBus(streamEl);
  const follow = createFollow({ streamEl, jumpEl, later, cancelLater, bus: scrollBus });
  wireScrollEffects(app, gpu, scrollBus);
  let scrollAt = 0;
  let scrollTimer = 0;
  // 长文追加时每 60ms 追一次底，约 16Hz。
  const SCROLL_MS = 60;
  const scrollEnd = () => {
    if (!follow.on) return;
    if (scrollTimer) return;
    const wait = Math.max(0, SCROLL_MS - (Date.now() - scrollAt));
    scrollTimer = later(wait, () => {
      scrollTimer = 0;
      scrollAt = Date.now();
      if (follow.on) streamEl.scrollTop = streamEl.scrollHeight;
    });
  };
  return {
    app, gpu, raw, log: env.log || { warn() {} }, push, flip, lowPower, MAX_ITEMS, THINK_MAX, q,
    streamEl, innerEl, composerEl, liveEl, inputEl, sendEl, jumpEl, dotEl, healthEl, toastLayer, pickEl,
    modelPicker, verEl, gearEl, dockSettings, visionEl, paletteBtn, palette, panelVersion, win, doc,
    client, announce, dismissWelcome, scrollBus, follow, scrollEnd,
  };
}
