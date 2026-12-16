import { play } from "../../../../lib/index.js";
import { copyFrames, hintOf } from "../presets.js";

function fallback(el, frames, done) {
  const last = frames[frames.length - 1] || {};
  if (last.opacity !== undefined) el.style.opacity = String(last.opacity);
  if (last.transform !== undefined) el.style.transform = last.transform;
  if (done) done();
  return null;
}

export function createPlayFrames({ view, getReduced, springEase, layers, active, serial, live }) {
  return function playFrames(el, frames, opt) {
    const x = opt || {};
    if (!el || !frames || !frames.length) return null;
    if (!view || typeof el.animate !== "function") return fallback(el, frames, x.onDone);
    // 拷贝一份要播放的帧，打断续接时只改这份拷贝，不能把 PRESETS 改脏。
    const framesToPlay = copyFrames(frames);
    const before = active.get(el);
    if (before) {
      // iOS / HarmonyOS 那种“打断不跳”的关键：先把当前合成样式接住，
      // 下一条动画从眼前这一帧继续，而不是回到预设起始帧。
      if (x.fromCurrent !== false) {
        try {
          const cs = view.getComputedStyle(el);
          const first = framesToPlay[0];
          if (cs && first) {
            if (first.opacity !== undefined) first.opacity = Number(cs.opacity);
            if (first.transform !== undefined && cs.transform && cs.transform !== "none") first.transform = cs.transform;
          }
        } catch (e) { /* best-effort：读不到样式就不接 */ }
      }
      before.cancel();
    }
    // 系统开了“减少动效”时仍保留 120ms 的短过渡，而不是让界面变成硬切。
    const reduced = getReduced();
    const duration = reduced ? 120 : Math.max(0, Number(x.duration) || 360);
    const delay = reduced ? 0 : Math.max(0, Number(x.delay) || 0);
    layers.hold(el, hintOf(frames));
    const mine = (serial.get(el) || 0) + 1;
    serial.set(el, mine);
    const anim = play(el, framesToPlay, {
      duration,
      delay,
      easing: x.easing || springEase,
      fill: x.fill || "both",
      iterations: 1,
    });
    let settled = false;
    const holdStill = !!x.hold;
    const cleanup = () => {
      // 旧动画的取消/结束回调不能删掉新动画的 active，但自己的 hold 必须释放。
      layers.drop(el);
      if ((serial.get(el) || 0) === mine) active.delete(el);
      live.delete(anim);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if ((serial.get(el) || 0) === mine && x.onDone) x.onDone();
    };
    anim.onfinish = () => {
      if (holdStill) return;
      finish();
      anim.cancel();
    };
    anim.oncancel = () => {
      if (settled) return;
      settled = true;
      cleanup();
    };
    active.set(el, anim);
    live.add(anim);
    return anim;
  };
}
