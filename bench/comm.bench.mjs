import { events } from "../src/services/transport.local/index.js";

const enc = new TextEncoder();
const n = Number(process.argv[2] || 100000);
const group = Number(process.argv[3] || 1);
const frames = [];
for (let i = 0; i < n; i += 1) {
  frames.push('data: ' + JSON.stringify({ choices: [{ delta: { content: "一" } }] }) + "\n\n");
}
const body = new ReadableStream({
  start(c) {
    for (let i = 0; i < frames.length; i += group) {
      c.enqueue(enc.encode(frames.slice(i, i + group).join("")));
    }
    c.close();
  },
});
const t0 = performance.now();
let count = 0;
for await (const ev of events(body)) { if (ev.t === "delta") count += 1; }
console.log(JSON.stringify({
  frames: n, group, deltas: count,
  ms: Math.round(performance.now() - t0),
  rss_mb: Math.round(process.memoryUsage().rss / 1048576),
}));
