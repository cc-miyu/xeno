import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXE = process.env.MIYU_FIREFOX || "/home/user/.cache/ms-playwright/firefox-1532/firefox/firefox";
const TEMPLATE = ROOT;
const DIST = `${TEMPLATE}/dist`;
const STYLES = `${TEMPLATE}/extension/styles`;
const source = readFileSync(`${TEMPLATE}/extension/sidebar.html`, "utf8");
const sheets = ["tokens.css", "layout.css", "motion.css", "aurora.css"];
const css = sheets.map((n) => readFileSync(`${STYLES}/${n}`, "utf8")).join("\n");
const abs = (s) => s
  .replace(/href="styles\/([^"]+)"/g, (_, n) => `href="file://${STYLES}/${n}"`)
  .replace('src="app.bundle.js"', `src="file://${DIST}/app.bundle.js"`);
const linked = abs(source);
const inline = abs(source.replace(/\n\s*<link rel="stylesheet" href="styles\/[^"]+">/g, ""))
  .replace("</head>", `<style>\n${css}\n</style>\n</head>`);
writeFileSync("/tmp/miyu-linked.html", linked);
writeFileSync("/tmp/miyu-inline.html", inline);
const pages = [
  ["linked", "file:///tmp/miyu-linked.html"],
  ["inline", "file:///tmp/miyu-inline.html"],
];

const mock = () => {
  const listeners = [];
  const state = {
    cfg: { showThink: false, prewarm: true, lanes: ["zen/m0"], mainModel: "zen/m0", requestMs: 20000, turnMs: 300000 },
    pool: [{ ref: "zen/m0", label: "M0", prov: "zen", caps: ["chat", "tools"], usable: true }],
    waits: [], oc: { models: [] },
  };
  const reply = (m, d) => listeners.forEach((fn) => fn({ v: 2, id: m.id, ok: true, data: d }));
  const port = {
    postMessage(m) { if (m.op === "state") setTimeout(() => reply(m, state), 0); else setTimeout(() => reply(m, { ok: true }), 0); },
    onMessage: { addListener(fn) { listeners.push(fn); } },
    disconnect() {},
  };
  window.browser = {
    runtime: { connect: () => port, getManifest: () => ({ version: "27.3.16" }), getURL: (x) => x },
    tabs: { create() {} },
    storage: { local: { get: async () => ({}), set: async () => {} } },
  };
};

const samples = [];
for (let round = 0; round < 10; round += 1) {
  for (const [name, url] of (round % 2 ? pages.slice().reverse() : pages)) {
    const browser = await firefox.launch({ headless: true, executablePath: EXE });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.addInitScript(mock);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const p = performance.getEntriesByType("paint").find((x) => x.name === "first-contentful-paint");
      const nav = performance.getEntriesByType("navigation")[0];
      return { fcp: p ? Math.round(p.startTime) : null, dcl: Math.round(nav.domContentLoadedEventEnd), nodes: document.querySelectorAll("*").length };
    });
    samples.push({ round, name, ...r });
    await browser.close();
  }
}
const med = (rows) => rows.slice().sort((a, b) => a - b)[Math.floor(rows.length / 2)];
const result = {};
for (const [name] of pages) {
  const rows = samples.filter((x) => x.name === name);
  result[name] = { fcp: med(rows.map((x) => x.fcp)), dcl: med(rows.map((x) => x.dcl)), samples: rows.map((x) => x.fcp) };
}
console.log(JSON.stringify({ at: new Date().toISOString(), runs: result }, null, 2));
writeFileSync(new URL("./paint-results.json", import.meta.url), JSON.stringify({ at: new Date().toISOString(), runs: result }, null, 2) + "\n");
