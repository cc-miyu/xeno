import { spawn } from "node:child_process";
const PORT = Number(process.env.CDP_PORT || 9333);
const PAGE_URL = new URL("./preview.html", import.meta.url).href;
const chrome = spawn("chromium", [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--remote-debugging-port=" + PORT, "--window-size=390,844", PAGE_URL,
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function info() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const r = await fetch("http://127.0.0.1:" + PORT + "/json");
      const list = await r.json();
      const page = list.find((x) => x.type === "page");
      if (page) return page;
    } catch (e) { /* chromium 还没起来 */ }
    await sleep(100);
  }
  throw new Error("chromium devtools 没起来");
}
const page = await info();
const ws = new WebSocket(page.webSocketDebuggerUrl);
const waiters = new Map();
let seq = 0;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
});
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
const call = (method, params) => new Promise((resolve, reject) => {
  const id = (seq += 1);
  waiters.set(id, (m) => m.error ? reject(new Error(m.error.message)) : resolve(m.result));
  ws.send(JSON.stringify({ id, method, params: params || {} }));
});
await call("Performance.enable");
await sleep(1800);
const pick = (m) => Object.fromEntries((m.metrics || []).map((x) => [x.name, x.value]));
const a = pick(await call("Performance.getMetrics"));
const wall0 = Date.now();
await sleep(6000);
const b = pick(await call("Performance.getMetrics"));
const wall = (Date.now() - wall0) / 1000;
const out = {
  wallSec: Number(wall.toFixed(2)),
  taskSec: Number((b.TaskDuration - a.TaskDuration).toFixed(3)),
  scriptSec: Number((b.ScriptDuration - a.ScriptDuration).toFixed(3)),
  layoutSec: Number((b.LayoutDuration - a.LayoutDuration).toFixed(3)),
  styleSec: Number((b.RecalcStyleDuration - a.RecalcStyleDuration).toFixed(3)),
  cpuPct: Number((((b.TaskDuration - a.TaskDuration) / wall) * 100).toFixed(1)),
  nodes: b.Nodes,
};
console.log(JSON.stringify(out));
ws.close();
chrome.kill("SIGKILL");
