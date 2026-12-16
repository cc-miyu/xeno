import { liveControls } from "../../../lib/index.js";
import { createCompute } from "./gpu.js";
import { createCapture } from "./vision/capture.js";
import { createRun } from "./vision/run.js";

// 识屏只做装配：截图、读页、OCR、候选执行各自成文件。
export function createVision(deps) {
  const d = deps || {};
  const gpu = d.gpu || createCompute({ document: typeof document !== "undefined" ? document : null });
  const live = new Map();
  const shots = new Map();
  const ctx = {
    browser: d.browser,
    tabs: d.tabs,
    catalog: d.catalog,
    gateway: d.gateway,
    net: d.net,
    gpu,
    clock: d.clock,
    getCfg: typeof d.config === "function" ? d.config : () => ({}),
    live,
    shots,
  };
  let shotSeq = 0;
  const nextShot = () => ++shotSeq;
  const capture = createCapture({
    b: ctx.browser,
    tabs: ctx.tabs,
    shots,
    nextShot,
  });
  ctx.capture = capture;
  const controls = liveControls(live);
  const run = createRun(ctx);
  return {
    capture, run, stop: controls.stop, stopAll: controls.stopAll, live: () => Array.from(live.keys()),
    gpuInfo: () => (gpu && typeof gpu.info === "function" ? gpu.info() : { available: false, api: "none", hardware: false, renderer: "", reason: "没有 GPU 适配层" }),
  };
}
