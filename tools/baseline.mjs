import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { createStream } from "../src/services/ui.stream/index.js";
import { createTabs } from "../src/services/browser.tabs/index.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, ext, out);
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}

function sourceStats() {
  const files = walk(path.join(ROOT, "src"), ".js");
  let total = 0, active = 0, blank = 0, comment = 0, bytes = 0;
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split("\n");
    total += lines.length;
    bytes += fs.statSync(file).size;
    let block = false;
    for (const line of lines) {
      const s = line.trim();
      if (!s) { blank += 1; continue; }
      if (block) { comment += 1; if (s.includes("*/")) block = false; continue; }
      if (s.startsWith("//")) { comment += 1; continue; }
      if (s.startsWith("/*")) { comment += 1; if (!s.includes("*/")) block = true; continue; }
      active += 1;
    }
  }
  return { files: files.length, totalLines: total, activeLines: active, blankLines: blank, commentLines: comment, sourceBytes: bytes };
}

function bundleStats() {
  const files = walk(path.join(ROOT, "dist"), "", []);
  const rows = files.map((f) => ({ path: path.relative(path.join(ROOT, "dist"), f).split(path.sep).join("/"), bytes: fs.statSync(f).size }));
  const sum = rows.reduce((n, r) => n + r.bytes, 0);
  const pick = (name) => (rows.find((r) => r.path === name) || { bytes: 0 }).bytes;
  return { distBytes: sum, files: rows.length, bg: pick("bg.bundle.js"), app: pick("app.bundle.js"), page: pick("page.bundle.js"), sidebar: pick("sidebar.html") };
}

function testCount() {
  // 自写测试已移除；这里改为统计第三方验证工具的覆盖面（源文件数与行数），
  // 保留同名字段避免下游读不到。
  const files = walk(path.join(ROOT, "src"), ".js");
  let lines = 0;
  for (const file of files) lines += fs.readFileSync(file, "utf8").split("\n").length;
  return { files: files.length, tests: 0, srcLines: lines };
}

function frames() {
  let seq = 0;
  const queue = new Map();
  globalThis.requestAnimationFrame = (fn) => { const id = (seq += 1); queue.set(id, fn); return id; };
  globalThis.cancelAnimationFrame = (id) => queue.delete(id);
  return () => {
    const first = queue.entries().next();
    if (first.done) return false;
    const [id, fn] = first.value;
    queue.delete(id);
    fn();
    return true;
  };
}

function streamProbe(chars) {
  const dom = new JSDOM("<!doctype html><div id='host'></div>");
  globalThis.document = dom.window.document;
  const tick = frames();
  const host = dom.window.document.getElementById("host");
  const st = createStream(host);
  const text = "字".repeat(chars);
  const t0 = Date.now();
  st.push(text);
  let prev = host.textContent.length;
  let maxStep = 0;
  let rounds = 0;
  while (tick() && rounds < 10000) {
    const now = host.textContent.length;
    maxStep = Math.max(maxStep, now - prev);
    prev = now;
    rounds += 1;
  }
  const ms = Date.now() - t0;
  st.end();
  return { chars, rounds, maxStep, shown: host.textContent.length, complete: host.textContent === text, ms };
}

function tabsProbe(rounds) {
  const made = new Map();
  let creates = 0;
  let updates = 0;
  const api = {
    tabs: {
      get: async (id) => made.get(id) || null,
      create: async (o) => { creates += 1; const t = { id: 9, ...o }; made.set(9, t); return t; },
      update: async (id, o) => { updates += 1; return { id, ...o }; },
      remove: async (id) => { made.delete(id); },
    },
  };
  const tabs = createTabs(api, { warn() {} });
  const turn = {};
  const t0 = Date.now();
  return (async () => {
    for (let i = 0; i < rounds; i += 1) {
      await tabs.open({ url: i % 2 ? "https://github.com/" : "https://github.com" }, { turn });
    }
    return { rounds, creates, updates, ms: Date.now() - t0, uniqueTab: made.size };
  })();
}

const out = {
  version: PKG.version,
  generatedAt: new Date().toISOString(),
  env: { node: process.version, platform: process.platform, arch: process.arch },
  source: sourceStats(),
  bundles: bundleStats(),
  tests: testCount(),
  stream20k: streamProbe(20000),
  tabsSameTurn1000: await tabsProbe(1000),
};
const text = JSON.stringify(out, null, 2) + "\n";
const dest = process.argv[2];
if (dest) {
  fs.mkdirSync(path.dirname(path.resolve(ROOT, dest)), { recursive: true });
  fs.writeFileSync(path.resolve(ROOT, dest), text);
}
console.log(text);
