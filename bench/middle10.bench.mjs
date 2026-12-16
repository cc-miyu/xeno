// 中间层 CPU 微基准：HTML 提取 / 页面扫描 / 本机流 / 工具目录与执行器。
// 只测 Node 纯 CPU 与解析开销；不是 Firefox + HD610 真机，也不代表端到端首字。
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

import { textFromHtml } from "../src/services/net.fetch/impl/net.js";
import { installPageAgent } from "../src/services/browser.page/index.js";
import { createLocalTransport } from "../src/services/transport.local/index.js";
import { createClock } from "../src/core/index.js";
import { canonical, catalogDoc, normalizeCall } from "../src/lib/tools/index.js";
import { createExecutor } from "../src/services/tool.executor/index.js";

const enc = new TextEncoder();
const now = () => performance.now();
const cpuUs = () => { const u = process.cpuUsage(); return u.user + u.system; };

async function bench(name, ops, fn, reps = 5) {
  // 先跑一小段，避免把 JIT 预热算进第一轮。
  await fn(Math.max(1, Math.round(ops / 10)));
  const ms = [];
  const cpu = [];
  for (let r = 0; r < reps; r += 1) {
    const t0 = now();
    const c0 = cpuUs();
    await fn(ops);
    ms.push(now() - t0);
    cpu.push((cpuUs() - c0) / 1000);
  }
  const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  const m = mid(ms);
  const c = mid(cpu);
  return {
    name, ops, reps,
    ms: Math.round(m * 10) / 10,
    cpuMs: Math.round(c * 10) / 10,
    usPerOp: Math.round((c * 1000 / ops) * 10) / 10,
  };
}

function htmlDoc(n) {
  const rows = Array.from({ length: n }, (_, i) =>
    '<section class="row"><h2>标题 ' + i + '</h2><p>正文 &amp; 内容 ' + i + '，'
    + '<a href="/a/' + i + '">链接</a></p><script>var x=' + i + ';</script></div>');
  return "<!doctype html><html><head><style>.row{color:#000}</style></head><body>"
    + rows.join("") + "</body></html>";
}

function pageDom(n) {
  const rows = Array.from({ length: n }, (_, i) =>
    '<div class="row"><span>行 ' + i + '</span><button data-i="' + i + '">按钮' + i + '</button>'
    + '<a href="/x/' + i + '">链接' + i + '</a></div>');
  const dom = new JSDOM("<title>基准页</title><body>" + rows.join("") + "</body>", {
    url: "https://example.com/bench",
  });
  dom.window.Element.prototype.getBoundingClientRect = () => ({
    width: 20, height: 20, top: 0, left: 0, right: 20, bottom: 20, x: 0, y: 0,
  });
  dom.window.Element.prototype.scrollIntoView = () => {};
  const browser = { runtime: { onMessage: { addListener() {} }, sendMessage: async () => {} } };
  const agent = installPageAgent({ window: dom.window, document: dom.window.document, browser });
  return { dom, agent };
}

function legacyResponse(frames) {
  return new Response(new ReadableStream({
    start(c) {
      // 一个 256KB 左右的 chunk：专门压 legacy eat() 的行扫描。
      c.enqueue(enc.encode(frames));
      c.close();
    },
  }), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function legacyFetch(frames) {
  let sid = "s1";
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
    status, headers: { "Content-Type": "application/json" },
  });
  return async (url, init = {}) => {
    if (url.includes("/api/event")) return legacyResponse(frames);
    if (url.endsWith("/api/model")) return json({ location: { directory: "/tmp" }, data: [] });
    if (url.includes("/api/experimental/session/") && url.endsWith("/wait")) return json({ ok: true });
    if (url.includes("/api/session/") && url.includes("/message")) {
      return json({ data: [{ type: "assistant", content: [{ type: "text", text: "整段" }] }] });
    }
    if (url.includes("/api/session/") && url.includes("/prompt")) return json({ ok: true });
    if (url.includes("/api/session/") && url.includes("/interrupt")) return json({ ok: true });
    if (url.includes("/api/session/") && (init.method || "GET") === "DELETE") return json({ ok: true });
    if (url.endsWith("/api/session") && init.method === "POST") {
      return json({ data: [{ id: sid }] });
    }
    return json({}, 404);
  };
}

function legacyFrames(n) {
  let s = "";
  for (let i = 0; i < n; i += 1) {
    s += 'data: ' + JSON.stringify({
      type: "session.text.delta",
      data: { sessionID: "s1", delta: "字" + i },
    }) + "\n\n";
  }
  s += 'data: ' + JSON.stringify({ type: "session.text.ended", data: { sessionID: "s1", text: "完" } }) + "\n\n";
  s += 'data: ' + JSON.stringify({ type: "session.idle", data: { sessionID: "s1" } }) + "\n\n";
  return s;
}

const outDir = path.dirname(fileURLToPath(import.meta.url));
const html = htmlDoc(900);
const page = pageDom(1400);
const legacyN = 2400;
const frames = legacyFrames(legacyN);

const rows = [];
rows.push(await bench("html.textFromHtml.900rows", 40, async (n) => {
  let sink = 0;
  for (let i = 0; i < n; i += 1) sink += textFromHtml(html).length;
  return sink;
}));
rows.push(await bench("page.readCompact.1400rows", 40, async (n) => {
  let sink = 0;
  for (let i = 0; i < n; i += 1) sink += page.agent.read({ compact: true }).text.length;
  return sink;
}));
rows.push(await bench("page.waitText.immediate.1400rows", 30, async (n) => {
  let sink = 0;
  for (let i = 0; i < n; i += 1) {
    const got = await page.agent.handle("wait", { text: "行 0", timeout_ms: 80 });
    sink += got.ok ? 1 : 0;
  }
  return sink;
}));
rows.push(await bench("legacy.stream." + legacyN + "frames", 6, async (n) => {
  let sink = 0;
  for (let i = 0; i < n; i += 1) {
    const t = createLocalTransport({ clock: createClock({}), fetch: legacyFetch(frames) });
    const got = await t.legacyChat("http://127.0.0.1:9", "pw", {
      messages: [{ role: "user", content: "hi" }], modelId: "m", providerId: "p",
    }, { silentMs: 200, pollMs: 50, slowMs: 50 });
    sink += got.content.length;
  }
  return sink;
}));
rows.push(await bench("lib.tools.canonical.catalog", 10000, async (n) => {
  let sink = 0;
  for (let i = 0; i < n; i += 1) {
    sink += canonical("mcp__browser__read").length;
    sink += normalizeCall("miyu", { cmd: "read" }).name.length;
    if (i % 100 === 0) sink += catalogDoc(["read", "click", "type", "search"]).length;
  }
  return sink;
}));
rows.push(await bench("tool.executor.run", 3000, async (n) => {
  const ex = createExecutor({
    clock: createClock({}),
    cfg: () => ({ turnMs: 5000 }),
    registry: { canonical, toolOf: (name) => (name === "browser_read" ? { args: {}, run: "read", safe: true, concurrency: "safe" } : null), table: () => [] },
    read: async () => ({ text: "正文", hasMore: false, cursor: 0 }),
  });
  let sink = 0;
  for (let i = 0; i < n; i += 1) {
    const got = await ex.run("browser_read", {});
    sink += got.text.length;
  }
  return sink;
}));
// 实际 agent.loop / relay 都会把本轮 turn 传进执行器；这条才是热路径。
rows.push(await bench("tool.executor.sharedTurn", 10000, async (n) => {
  const clock = createClock({});
  const turn = clock.turn();
  const ex = createExecutor({
    clock,
    cfg: () => ({ turnMs: 5000 }),
    registry: { canonical, toolOf: (name) => (name === "browser_read" ? { args: {}, run: "read", safe: true, concurrency: "safe" } : null), table: () => [] },
    read: async () => ({ text: "正文", hasMore: false, cursor: 0 }),
  });
  let sink = 0;
  try {
    for (let i = 0; i < n; i += 1) {
      const got = await ex.run("browser_read", {}, { turn });
      sink += got.text.length;
    }
  } finally {
    turn.close();
  }
  return sink;
}));

const out = {
  at: new Date().toISOString(),
  env: process.version + " / " + process.arch,
  note: "Node 微基准，不是 Firefox + HD610 真机；每个场景跑 5 轮取中位数，CPU 为 process.cpuUsage，含 JIT 后的纯计算开销",
  rows,
};
fs.writeFileSync(path.join(outDir, "middle10-results.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
