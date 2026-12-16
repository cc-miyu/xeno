// ui.gpu — 侧栏的合成层调度器。
//
// 这里不逐帧跑 JS。所有动作都交给 Web Animations API：
// 关键帧只含 transform / opacity，Firefox 的 compositor 会把它们交给核显；
// 动画存续期间才临时提层（will-change），结束即撤销，不建常驻合成层。
import { createBindPress } from "./bind.js";
import { createProfile } from "./profile.js";
import { SPRING, SPRING_LINEAR, PRESETS, LOW_PRESETS } from "./presets.js";
import { createLayers } from "./gpu/layers.js";
import { createPlayFrames } from "./gpu/play.js";
import { createRunners } from "./gpu/runners.js";
import { createLifecycle } from "./gpu/lifecycle.js";

function createGpu(opts) {
  const o = opts || {};
  const view = o.window || (typeof window !== "undefined" ? window : null);
  const media = view && typeof view.matchMedia === "function"
    ? view.matchMedia("(prefers-reduced-motion: reduce)") : null;
  let reduced = !!(media && media.matches);
  const springEase = view && view.CSS && view.CSS.supports && view.CSS.supports("animation-timing-function", SPRING_LINEAR)
    ? SPRING_LINEAR : SPRING;

  const active = new WeakMap();
  const serial = new WeakMap();
  const live = new Set();
  const profile = createProfile(view);
  const layers = createLayers(profile);
  const playFrames = createPlayFrames({
    view, getReduced: () => reduced, springEase, layers, active, serial, live,
  });
  const { enter, exit, press, release, stagger } = createRunners({ playFrames, profile, springEase });
  const cancelAll = () => {
    live.forEach((a) => a.cancel());
    live.clear();
  };
  const setReduced = (v) => {
    reduced = !!v;
    if (reduced) cancelAll();
  };
  createLifecycle({ view, getMedia: () => media, live, setReduced, cancelAll });
  const bindPress = createBindPress({ press, release });

  return {
    animate: playFrames, enter, exit, press, release, stagger, cancelAll, profile, setReduced, bindPress,
    isReduced: () => reduced,
    presets: PRESETS,
  };
}

const shared = createGpu();
export const animate = shared.animate;
export const enter = shared.enter;
export const exit = shared.exit;
export const press = shared.press;
export const release = shared.release;
export const stagger = shared.stagger;
export const cancelAll = shared.cancelAll;
export const bindPress = shared.bindPress;
export const profile = shared.profile;
export const setReduced = shared.setReduced;
export const isReduced = shared.isReduced;
export const presets = shared.presets;
export { createGpu, PRESETS, LOW_PRESETS };
