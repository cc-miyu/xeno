// 设备档位：把“这台机器能干什么”拆成两个互不相干的维度。
//
// 为什么必须拆：CPU 弱和 GPU 弱在侧栏里是完全相反的处置。
//   CPU 弱（双核）：该少做 JS、少每帧布局、缩短动效——这些永远跑在 CPU 上。
//   GPU 弱（填充率低）：该少做大面积半透明与模糊，但**不该砍合成层**；
//   层越少，滚动和位移就越退回 CPU 重绘，反而更慢。
// 原先用 cores<=4 同时决定动效与层预算，等于拿 CPU 的结论去削 GPU 的预算，
// G3900 只有 2 核，会被误判成连 HD610 也带不动，方向正好反了。
//
// 口径：
//   cpu  —— 2 核及以下吃紧，3~4 核正常，更多不限
//   raster（光栅压力）—— 只看每帧要填多少像素：窗口面积 × DPR²。
//   400×900 @1x 约 0.36M 像素，HD610 毫不吃力；DPR≥2 或面积超 2.5M 才开始降层。
export function createTiers(view) {
  const nav = view && view.navigator;
  const win = view;
  // 读不到就当宽档：Firefox 在某些上下文不暴露 hardwareConcurrency，
  // 把“不知道”当成双核会让正常机器白白缩动效。
  const cores = Number(nav && nav.hardwareConcurrency) || 8;
  const dpr = Number(win && win.devicePixelRatio) || 1;
  const w = Number(win && win.innerWidth) || 420;
  const h = Number(win && win.innerHeight) || 900;
  const px = w * h * dpr * dpr;

  const cpu = cores <= 2 ? "tight" : cores <= 4 ? "normal" : "wide";
  const raster = px > 2_500_000 ? "heavy" : px > 1_200_000 ? "normal" : "light";

  return {
    cores,
    dpr,
    px: Math.round(px),
    cpu,
    raster,
    // 动效时长只跟 CPU 走：它是主线程上的定时与回调。
    enter: cpu === "tight" ? 180 : cpu === "normal" ? 300 : 420,
    spring: cpu === "tight" ? 220 : cpu === "normal" ? 330 : 440,
    exit: cpu === "tight" ? 130 : cpu === "normal" ? 190 : 260,
    // 层预算只跟光栅走：light/normal 给足，heavy 才收紧。
    // 8 层是 24.9 时代给“不确定 GPU”留的保险，用在 HD610 上是白亏。
    layerBudget: raster === "heavy" ? 10 : raster === "normal" ? 16 : 24,
    // 大面积半透明（斜纹、光晕）在 heavy 档才值得关。
  };
}
