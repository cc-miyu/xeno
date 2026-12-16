import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { createClock } from "../src/core/index.js";
import { createScheduler } from "../src/services/agent.scheduler/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, q) => {
  const s = xs.slice().sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))]);
};

async function scenario(name, n, concurrency, raceDelayMs) {
  const clock = createClock();
  let seq = 0;
  let starts = 0;
  const gateway = {
    call: async (model, req, hooks) => {
      starts += 1;
      // 95% 快线 80ms；每第 20 条模拟上游排队 2600ms。
      const strag = seq % 20 === 0;
      seq += 1;
      const delay = model === "backup" ? 80 : (strag ? 2600 : 80);
      await sleep(delay);
      hooks.onDelta("x", "x");
      return { content: "x", reasoning: "", tool_calls: [], ttft: delay, ms: delay, finish: "stop" };
    },
  };
  const scheduler = createScheduler({ gateway, clock, log: { warn() {} } });
  const lat = [];
  let next = 0;
  const worker = async () => {
    while (next < n) {
      const i = next; next += 1;
      const t0 = performance.now();
      await scheduler.call(["primary", "backup"], { messages: [{ role: "user", content: "b" + i }] }, {}, {
        lanes: 2, race: true, raceDelayMs,
        hedgeMs: 1500, stallMs: 3000, firstByteMs: 3000,
      });
      lat.push(performance.now() - t0);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return {
    name, n, concurrency, raceDelayMs,
    p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99),
    mean: Math.round(lat.reduce((a, b) => a + b, 0) / lat.length),
    startsPerCall: +(starts / n).toFixed(2),
  };
}

const rows = [];
for (const d of [0, 80, 120, 160, 240, 350]) rows.push(await scenario("dist-5%-straggler-r" + d, 200, 20, d));
const out = { at: new Date().toISOString(), model: "95% 80ms / 5% 2600ms, backup 80ms", rows };
fs.writeFileSync(new URL("./race-results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.table(rows);
