import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { createClock } from "../src/core/index.js";
import { createScheduler } from "../src/services/agent.scheduler/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (xs, q) => {
  const s = xs.slice().sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))]);
};

async function scenario(name, n, concurrency, opt) {
  const clock = createClock();
  let starts = 0;
  const hedgeAfter = [];
  const gateway = {
    call: async (model, req, hooks) => {
      starts += 1;
      const delay = model === "fast" ? opt.fastMs : opt.slowMs;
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
      await scheduler.call(["slow", "fast"], { messages: [{ role: "user", content: "b" + i }] }, {
        onHedge: (e) => hedgeAfter.push(e.afterMs),
      }, {
        lanes: 2, hedgeMs: opt.hedgeMs, stallMs: 3000, firstByteMs: opt.firstByteMs || 3000, race: !!opt.race,
      });
      lat.push(performance.now() - t0);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  await sleep(0);
  return {
    name, n, concurrency,
    p50: pct(lat, 0.5), p95: pct(lat, 0.95), p99: pct(lat, 0.99),
    mean: Math.round(lat.reduce((a, b) => a + b, 0) / lat.length),
    startsPerCall: +(starts / n).toFixed(2),
    hedgeAfter: hedgeAfter.slice(),
  };
}

const rows = [];
rows.push(await scenario("single-lane-100ms", 80, 20, { slowMs: 100, fastMs: 100, hedgeMs: 1500 }));
for (const c of [1, 4, 10, 20]) rows.push(await scenario("hedged-tail-c" + c, 80, c, { slowMs: 2600, fastMs: 80, hedgeMs: 1500 }));
rows.push(await scenario("no-hedge-tail-slow-2600ms", 80, 20, { slowMs: 2600, fastMs: 80, hedgeMs: 999999 }));
rows.push(await scenario("race-2lane-fast80-slow2600", 80, 20, { slowMs: 2600, fastMs: 80, hedgeMs: 1500, race: true }));
rows.push(await scenario("first-byte-3200-slow5000-fast80", 80, 20, { slowMs: 5000, fastMs: 80, hedgeMs: 999999, firstByteMs: 3200 }));
const out = { at: new Date().toISOString(), rows };
fs.writeFileSync(new URL("./scheduler-results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.table(rows);
