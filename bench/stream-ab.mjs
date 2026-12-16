import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { createNaive } from "../prototype/stream-naive.mjs";
import { createBatched } from "../prototype/stream-batched.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const CASES = [5000, 20000, 50000, 100000];
const RUNS = 7;

function once(make, text) {
  const dom = new JSDOM("<!doctype html><div id='host'></div>");
  const host = dom.window.document.getElementById("host");
  const s = make(host);
  const chunks = Array.from(text);
  const t0 = performance.now();
  for (const ch of chunks) s.push(ch);
  s.end();
  const ms = performance.now() - t0;
  const stats = s.stats();
  return {
    ms,
    complete: host.textContent === text,
    shown: host.textContent.length,
    writes: stats.writes,
    maxWrite: stats.maxWrite,
  };
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function p95(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)];
}

const rows = [];
for (const n of CASES) {
  const text = "字".repeat(n);
  for (const [name, make] of [["naive", createNaive], ["batched", createBatched]]) {
    // 预热不计入，避免首次 JSDOM / JIT 把第一轮拉成异常值。
    once(make, text);
    const samples = [];
    for (let i = 0; i < RUNS; i += 1) samples.push(once(make, text));
    const ms = samples.map((x) => x.ms);
    rows.push({
      case: n,
      impl: name,
      runs: RUNS,
      medianMs: +median(ms).toFixed(3),
      minMs: +Math.min(...ms).toFixed(3),
      p95Ms: +p95(ms).toFixed(3),
      writes: samples[0].writes,
      maxWrite: samples[0].maxWrite,
      complete: samples.every((x) => x.complete),
    });
  }
}

const byCase = {};
for (const r of rows) {
  byCase[r.case] ||= {};
  byCase[r.case][r.impl] = r;
}
for (const [n, pair] of Object.entries(byCase)) {
  pair.speedup = +(pair.naive.medianMs / pair.batched.medianMs).toFixed(2);
  pair.writeReduction = +(pair.naive.writes / pair.batched.writes).toFixed(2);
}

const out = {
  version: pkg.version,
  generatedAt: new Date().toISOString(),
  env: { node: process.version, platform: process.platform, arch: process.arch, runner: "jsdom-headless" },
  workload: "单字符分片，每次 push 都刷新 DOM；同一文本/同一 oracle",
  oracle: "target 与 host.textContent 完整；batched 单帧≤32；naive 只作性能对照",
  cases: byCase,
  note: "这是 jsdom headless 的原型 A/B，不是 CachyOS/G3900 真机；不能把这里的倍率外推成全链路 100x。",
};
const dest = process.argv[2] || "perf/stream-ab-25.0.json";
fs.mkdirSync(path.dirname(path.resolve(ROOT, dest)), { recursive: true });
fs.writeFileSync(path.resolve(ROOT, dest), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
