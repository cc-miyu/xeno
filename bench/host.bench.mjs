import { createKernel, defineService, createClock } from "../src/core/index.js";

const M = (id, requires, create) => ({
  manifest: {
    id, version: "27.3.12", provides: ["ping"], requires,
    grants: Object.fromEntries((requires || []).map((dep) => [dep, ["ping"]])),
    services: [],
  },
  create,
});

const host = createKernel({
  name: "bench", clock: createClock(),
  services: [
    M("bench.a", [], () => defineService({ ping: () => 1 })),
    M("bench.b", ["bench.a"], (ctx) => defineService({ ping: () => ctx.port("bench.a").ping() + 1 })),
  ],
});
await host.boot();
const api = host.api("bench.b");
for (let i = 0; i < 20000; i += 1) api.ping();
const n = 2_000_000;
const t0 = performance.now();
let sink = 0;
for (let i = 0; i < n; i += 1) sink += api.ping();
const ms = performance.now() - t0;
console.log(JSON.stringify({
  bench: "host.facade", version: "27.3.12", calls: n,
  ms: Number(ms.toFixed(1)),
  opsPerSec: Math.round((n / ms) * 1000),
  sink,
}));
