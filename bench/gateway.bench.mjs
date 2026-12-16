// 网关/SSE 微基准：只测 Node 纯解析与回退路径，不冒充 Firefox+HD610 真机。
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import { events, consume, parseCompletion, whyEmpty } from "../src/services/transport.local/index.js";
import { createGateway } from "../src/services/transport.gateway/index.js";
import { createCatalog } from "../src/services/model.catalog/index.js";
import { coerceConfig, ENDPOINT, OC_BASE } from "../src/services/store.config/index.js";
import { createClock } from "../src/core/index.js";

const enc = new TextEncoder();
const frame = (obj) => "data: " + JSON.stringify(obj) + "\n\n";
const stream = (text) => new ReadableStream({
  start(c) { c.enqueue(enc.encode(text)); c.close(); },
});
const ms = (t0) => Math.round((performance.now() - t0) * 10) / 10;

async function sseBench(n) {
  const text = frame({ choices: [{ delta: { content: "字" } }] }).repeat(n);
  const t0 = performance.now();
  const got = await consume(events(stream(text)));
  return { n, ms: ms(t0), chars: got.content.length, frames: got.frames };
}

async function multiLineBench(n) {
  const one = 'data: {"choices":[{"delta":{"content":"多"}}]}\n\n';
  const text = one.repeat(n);
  const t0 = performance.now();
  const got = await consume(events(stream(text)));
  return { n, ms: ms(t0), chars: got.content.length };
}

async function jsonFallbackBench(n) {
  const catalog = createCatalog({ endpoint: ENDPOINT, ocBase: OC_BASE });
  const cfg = coerceConfig({ zenKey: "z", lanes: ["zen/big-pickle"] });
  const payload = JSON.stringify({ choices: [{ message: { content: "整段" }, finish_reason: "stop" }] });
  const gw = createGateway({
    catalog, clock: createClock({}),
    sse: { events, consume, parseCompletion, whyEmpty },
    config: () => cfg,
    fetch: async () => new Response(payload, { status: 200, headers: { "Content-Type": "application/json" } }),
    log: { warn() {} },
  });
  const t0 = performance.now();
  for (let i = 0; i < n; i += 1) {
    const got = await gw.call("zen/big-pickle", { messages: [{ role: "user", content: "hi" }] }, {});
    if (got.content !== "整段") throw new Error("JSON 回退内容不对");
  }
  return { n, ms: ms(t0) };
}

const out = {
  at: new Date().toISOString(),
  env: process.version + " / " + process.arch,
  note: "Node 微基准，不是 Firefox + HD610 真机",
  sse: await sseBench(20000),
  multiline: await multiLineBench(5000),
  jsonFallback: await jsonFallbackBench(200),
};
fs.writeFileSync(new URL("./gateway-results.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
