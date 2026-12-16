// 动画预设是数据表，单独放；低配裁剪和 will-change 提示只在这里算一次。
export const SPRING = "cubic-bezier(.32,.72,.24,1)";
// 采样一条阻尼弹簧，Firefox 115 支持 linear()；不支持就退回上面的贝塞尔。
// 阻尼比调高：过冲只剩 1.4%，能看到一次极轻的回弹，但不会“弹成气球”。
export const SPRING_LINEAR = (() => {
  const pts = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const v = 1 - Math.exp(-7 * t) * Math.cos(5.2 * t);
    pts.push(v.toFixed(3));
  }
  return "linear(" + pts.join(", ") + ")";
})();
export const EASE = "cubic-bezier(.2,.8,.2,1)";
export const OUT = "cubic-bezier(.4,0,1,1)";

const REST = "translate3d(0,0,0) scale(1)";

export const PRESETS = {
  rise: [
    { opacity: 0, transform: "translate3d(0,14px,0) scale(.975)" },
    { opacity: 1, transform: REST },
  ],
  chrome: [
    { opacity: 0, transform: "translate3d(0,-10px,0) scale(.99)" },
    { opacity: 1, transform: REST },
  ],
  dock: [
    { opacity: 0, transform: "translate3d(0,18px,0) scale(.97)" },
    { opacity: 1, transform: REST },
  ],
  bubbleMe: [
    { opacity: 0, transform: "translate3d(14px,10px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  bubbleAi: [
    { opacity: 0, transform: "translate3d(-7px,12px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  bubble: [
    { opacity: 0, transform: "translate3d(0,14px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  chip: [
    { opacity: 0, transform: "translate3d(0,8px,0) scale(.94)" },
    { opacity: 1, transform: REST },
  ],
  toast: [
    { opacity: 0, transform: "translate3d(0,12px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  modelMenu: [
    { opacity: 0, transform: "translate3d(0,-10px,0) scale(.97) scaleY(.86)" },
    { opacity: 1, offset: .2 },
    { opacity: 1, transform: "translate3d(0,0,0) scale(1) scaleY(1)" },
  ],
  modelMenuOut: [
    { opacity: 1, transform: "translate3d(0,0,0) scale(1) scaleY(1)" },
    { opacity: 0, transform: "translate3d(0,-8px,0) scale(.985) scaleY(.94)" },
  ],
  palette: [
    { opacity: 0, transform: "translate3d(0,-16px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  drawer: [
    { opacity: 0, transform: "translate3d(0,24px,0) scale(.94)" },
    { opacity: 1, transform: REST },
  ],
  error: [
    { opacity: 0, transform: "translate3d(0,8px,0) scale(.96)" },
    { opacity: 1, transform: REST },
  ],
  fade: [
    { opacity: 0 },
    { opacity: 1 },
  ],
  fadeOut: [
    { opacity: 1 },
    { opacity: 0 },
  ],
  press: [
    { transform: REST },
    { transform: "translate3d(0,0,0) scale(.94)" },
  ],
  release: [
    { transform: "translate3d(0,0,0) scale(.94)" },
    { transform: "translate3d(0,0,0) scale(1.012)", offset: .48 },
    { transform: REST },
  ],
  pulse: [
    { transform: REST },
    { transform: "translate3d(0,0,0) scale(1.015)", offset: .4 },
    { transform: REST },
  ],
  shake: [
    { transform: "translate3d(0,0,0)" },
    { transform: "translate3d(-3px,0,0)", offset: .18 },
    { transform: "translate3d(3px,0,0)", offset: .36 },
    { transform: "translate3d(-2px,0,0)", offset: .54 },
    { transform: "translate3d(0,0,0)" },
  ],
  exit: [
    { opacity: 1, transform: REST },
    { opacity: 0, transform: "translate3d(0,8px,0) scale(.975)" },
  ],
  toastOut: [
    { opacity: 1, transform: REST },
    { opacity: 0, transform: "translate3d(0,-5px,0) scale(.985)" },
  ],
  drawerOut: [
    { opacity: 1, transform: REST },
    { opacity: 0, transform: "translate3d(0,9px,0) scale(.978)" },
  ],
  paletteOut: [
    { opacity: 1, transform: REST },
    { opacity: 0, transform: "translate3d(0,-6px,0) scale(.99)" },
  ],
};

export const copyFrames = (frames) => frames.map((f) => Object.assign({}, f));

// 低配核显的入口不做缩放：整块文字/玻璃面板从 .94 放大到 1 时，Firefox 要
// 在缩放过程中反复重采样；纯 translate + opacity 才是合成器最省的道路。
// 按压缩放、回弹这类“小元素触感”保留，不能把所有反馈都抹平。
const SCALE_RE = /\s*scale(?:X|Y)?\([^)]*\)/g;
const FEEDBACK = new Set(["press", "release", "pulse", "shake"]);
const stripScale = (frames) => frames.map((f) => {
  if (typeof f.transform !== "string" || !f.transform.includes("scale")) return f;
  const transform = f.transform.replace(SCALE_RE, "").trim();
  return Object.assign({}, f, { transform: transform || "translate3d(0,0,0)" });
});
// 大面板在低配机上连透明度都不叠：抽屉/菜单/命令卡是不透明面板，
// 纯位移进场不会触发整块 alpha 混合。抽屉退场仍保留 fade，因为 .on
// 一摘掉 CSS 就会把 opacity 归零，不能只靠位移。
const CLEAR_OPACITY = new Set(["drawer", "palette", "paletteOut", "modelMenu", "modelMenuOut"]);
const stripOpacity = (frames) => frames.map((f) => {
  if (!("opacity" in f)) return f;
  const next = Object.assign({}, f);
  delete next.opacity;
  return next;
});
export const LOW_PRESETS = Object.fromEntries(
  Object.entries(PRESETS).map(([name, frames]) => {
    if (FEEDBACK.has(name)) return [name, frames];
    const next = stripScale(frames);
    return [name, CLEAR_OPACITY.has(name) ? stripOpacity(next) : next];
  }),
);

// 只按关键帧真正动到的属性提层：纯 opacity 淡入不该顺手把元素提成
// transform 层，按压也只动 transform。少一层就少一份 HD610 的显存和合成。
const HINTS = new WeakMap();
export const hintOf = (frames) => {
  const hit = HINTS.get(frames);
  if (hit !== undefined) return hit;
  let transform = false;
  let opacity = false;
  for (const f of frames || []) {
    if (Object.prototype.hasOwnProperty.call(f, "transform")) transform = true;
    if (Object.prototype.hasOwnProperty.call(f, "opacity")) opacity = true;
  }
  const hint = [transform ? "transform" : "", opacity ? "opacity" : ""].filter(Boolean).join(", ");
  HINTS.set(frames, hint);
  return hint;
};

