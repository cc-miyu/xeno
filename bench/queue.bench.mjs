// 排队切家微基准：只量“503 + Retry-After 后多久发出下一条”，
// 不把真实模型 prefill、TLS、跨国 RTT 算进来。云主机回环，非真机口径。
import { createCatalog } from "../src/services/model.catalog/index.js";
import { coerceConfig } from "../src/services/store.config/index.js";
import { createGateway } from "../src/services/transport.gateway/index.js";
import { events, consume, whyEmpty } from "../src/services/transport.local/index.js";
import { createClock } from "../src/core/index.js";

const ENDPOINT = "https://open.bigmodel.cn/api/paas/v4";
const OC_BASE = "http://127.0.0.1:49374";
const enc = new TextEncoder();
const frame = (obj) => "data: " + JSON.stringify(obj) + "\n\n";
const sse = (rows) => new Response(new ReadableStream({
  start(c) { for (const row of rows) c.enqueue(enc.encode(row)); c.close(); },
}), { status: 200, headers: { "content-type": "text/event-stream" } });
const sseResponse = (rows) => sse(rows);

const catalog = createCatalog({ endpoint: ENDPOINT, ocBase: OC_BASE });
const cfg = coerceConfig({ zenKey: "z", key: "k", lanes: ["zen/big-pickle", "zhipu/glm-4.7-flash"], retries: 1 });
const real = createClock({});
let slept = 0;
const clock = {
  turn: real.turn,
  sleep: async (ms) => { slept += ms; await real.sleep(ms); },
};
let calls = 0;
const fetchFake = async () => {
  calls += 1;
  if (calls % 2 === 1) return new Response('{"error":{"message":"queue full"}}', { status: 503, headers: { "retry-after": "2" } });
  return sseResponse([frame({ choices: [{ delta: { content: "一" }, finish_reason: "stop" }] })]);
};
const gw = createGateway({
  catalog, clock,
  sse: { events, consume, whyEmpty },
  config: () => cfg, fetch: fetchFake, log: { warn() {} },
});
const t0 = performance.now();
const got = await gw.call("zen/big-pickle", { messages: [{ role: "user", content: "hi" }], retries: 1, cacheKey: "miyu-bench" }, {});
const newMs = performance.now() - t0;
console.log(JSON.stringify({
  new_switch_ms: Math.round(newMs * 10) / 10,
  local_sleep_ms: slept,
  content: got.content,
  old_retry_after_floor_ms: 2000,
  removed_floor_pct: 100,
}));
