import { EASE, LOW_PRESETS, OUT, PRESETS } from "../presets.js";

export function createRunners({ playFrames, profile, springEase }) {
  const enter = (el, preset, opt) => {
    const x = Object.assign({}, opt || {});
    const p = profile();
    x.duration = x.duration || (preset === "bubble" || preset === "drawer" || preset === "palette" ? p.spring : p.enter);
    x.easing = x.easing || springEase;
    const table = p.low ? LOW_PRESETS : PRESETS;
    return playFrames(el, table[preset] || table.rise, x);
  };

  const exit = (el, preset, opt) => {
    const x = Object.assign({}, opt || {});
    const p = profile();
    x.duration = x.duration || p.exit;
    x.easing = x.easing || OUT;
    const table = p.low ? LOW_PRESETS : PRESETS;
    return playFrames(el, table[preset] || table.exit, x);
  };

  // 按压/松开是已知的固定起止帧，不需要为“从当前帧续接”读一次计算样式。
  const press = (el, opt) => {
    const p = profile();
    return playFrames(el, PRESETS.press,
      Object.assign({ duration: p.low ? 60 : 90, easing: EASE, fill: "forwards", hold: true, fromCurrent: false }, opt || {}));
  };
  const release = (el, opt) => {
    const p = profile();
    return playFrames(el, PRESETS.release,
      Object.assign({ duration: p.low ? 180 : 270, easing: springEase, fromCurrent: false }, opt || {}));
  };

  const stagger = (list, preset, opt) => {
    const x = opt || {};
    const p = profile();
    const asked = Number(x.step) || 38;
    // 低配不把 70ms 一个的错峰硬拖成 700ms；整组最多 18ms 一个。
    const step = p.low ? Math.min(asked, 18) : asked;
    (list || []).forEach((el, i) => {
      if (!el) return;
      const item = Object.assign({}, x, { delay: (Number(x.delay) || 0) + i * step });
      enter(el, preset, item);
    });
  };
  return { enter, exit, press, release, stagger };
}
