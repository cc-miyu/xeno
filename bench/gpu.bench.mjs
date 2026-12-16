// ui.gpu 微基准：Node 模拟 DOM，只测提层/预算/生命周期 JS 开销。
// 不是 Firefox + HD610 的 GPU 实测；真机合成耗时仍以 about:profiling 为准。
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import { createGpu } from "../src/services/ui.gpu/impl/gpu.js";

const view = {
  navigator: { hardwareConcurrency: 2, deviceMemory: 4 },
  CSS: { supports: () => false },
  matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
  getComputedStyle: () => ({ opacity: "1", transform: "none" }),
  document: { hidden: false, addEventListener() {} },
};
const mkEl = () => ({
  nodeType: 1, style: { willChange: "" }, hasAttribute: () => false,
  animate: () => {
    const a = { onfinish: null, oncancel: null, cancel() { if (this.oncancel) this.oncancel(); } };
    return a;
  },
});

const gpu = createGpu({ window: view });
const el = mkEl();
const N = 50000;
const t0 = performance.now();
for (let i = 0; i < N; i += 1) {
  const a = gpu.enter(el, "bubble");
  a.onfinish();
}
const ms = Math.round((performance.now() - t0) * 10) / 10;

const els = Array.from({ length: 2000 }, mkEl);
for (const n of els) gpu.enter(n, "bubble");
const hinted = els.filter((n) => n.style.willChange).length;
const out = {
  at: new Date().toISOString(),
  note: "Node 模拟 DOM，不是 Firefox + HD610 真机",
  cycles: N,
  ms,
  perCycleUs: Math.round((ms * 1000 / N) * 10) / 10,
  layerBudget: gpu.profile().layerBudget,
  hintedAt2000: hinted,
};
fs.writeFileSync(new URL("./gpu-results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
