// CPU / heap / DOM / interaction profile for the sidebar UI.
// Uses Chromium + CDP because Firefox Playwright does not expose process counters.
// This is a relative A/B bench, not a claim about the user's G3900.
import { chromium } from '/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.mjs';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = '/usr/local/bin/chromium';
const PAGE = process.env.MIYU_PAGE || 'file://' + path.join(ROOT, 'dist/sidebar.html');
const CHUNKS = 320;
const CHUNK = 64;
const TURNS = Math.max(1, Number(process.env.MIYU_PROFILE_TURNS) || 12);
const VERSION = process.env.MIYU_VERSION || '27.3.11';
const OUT = process.env.MIYU_PROFILE_OUT || new URL('./profile-results.json', import.meta.url).pathname;

function state() {
  const pool = [];
  for (let i = 0; i < 24; i += 1) {
    pool.push({ ref: `zen/m${i}`, label: `Model ${i}`, prov: 'zen', caps: ['chat', 'tools'], usable: true, free: true });
  }
  return {
    cfg: {
      key: 'k', zenKey: 'z', ocBase: '', ocKey: '', requestMs: 20000, turnMs: 300000,
      showThink: false, think: 'off', candidates: 2, lanes: ['zen/m0', 'zen/m1'],
      mainModel: 'zen/m0', prewarm: true,
    },
    pool,
    waits: [{ requestMs: 8000, turnMs: 120000, label: '快' }, { requestMs: 20000, turnMs: 300000, label: '稳' }],
    oc: { models: [], directory: '' },
  };
}

function mockInit({ state, CHUNKS, CHUNK, VERSION }) {
  const listeners = [];
  const calls = [];
  const data = state;
  const reply = (m, payload) => listeners.forEach((fn) => fn({ v: 2, id: m.id, ok: true, data: payload }));
  const event = (turnId, topic, args) => listeners.forEach((fn) => fn({ v: 2, id: 'e-' + Math.random().toString(36).slice(2), op: 'event:' + topic, args }));
  const port = {
    postMessage(m) {
      calls.push(m.op);
      if (m.op === 'state') { setTimeout(() => reply(m, data), 0); return; }
      if (m.op === 'warm') { setTimeout(() => reply(m, { n: 0, ok: true }), 0); return; }
      if (m.op === 'chat') {
        if (window.__miyuPerf) window.__miyuPerf.historyChars.push(JSON.stringify(m.args.history || []).length);
        const turnId = m.args.turnId;
        const full = '字'.repeat(CHUNKS * CHUNK);
        let i = 0;
        const tick = () => {
          if (i >= CHUNKS) {
            reply(m, { content: full, reasoning: '', meta: {}, mode: 'chat' });
            return;
          }
          event(turnId, 'delta', { turnId, t: '字'.repeat(CHUNK) });
          i += 1;
          setTimeout(tick, 4);
        };
        setTimeout(tick, 0);
        return;
      }
      setTimeout(() => reply(m, { ok: true }), 0);
    },
    onMessage: { addListener(fn) { listeners.push(fn); } },
    disconnect() {},
  };
  window.__miyuPerf = { calls, chats: 0, errors: [], historyChars: [] };
  window.addEventListener('error', (e) => window.__miyuPerf.errors.push(String(e.message || e)));
  window.browser = {
    runtime: { connect: () => port, getManifest: () => ({ version: VERSION }), getURL: (x) => x },
    tabs: { create() {} },
    storage: { local: { get: async () => ({}), set: async () => {} } },
  };
}

const byName = (list) => Object.fromEntries(list.map((m) => [m.name, m.value]));
async function snap(cdp) {
  const m = byName((await cdp.send('Performance.getMetrics')).metrics);
  return {
    task: m.TaskDuration,
    script: m.ScriptDuration,
    layout: m.LayoutDuration,
    style: m.RecalcStyleDuration,
    heap: m.JSHeapUsedSize,
    nodes: m.Nodes,
  };
}
async function collect(cdp) {
  try { await cdp.send('HeapProfiler.collectGarbage'); } catch (e) { /* optional */ }
}
const delta = (a, b) => ({
  taskMs: Math.round((b.task - a.task) * 1000),
  scriptMs: Math.round((b.script - a.script) * 1000),
  layoutMs: Math.round((b.layout - a.layout) * 1000),
  styleMs: Math.round((b.style - a.style) * 1000),
  heapDelta: Math.round(b.heap - a.heap),
});

async function waitTurn(page) {
  await page.waitForFunction(() => {
    const txt = document.querySelector('.stream .txt:last-of-type');
    return txt && txt.textContent.length >= 20000;
  }, null, { timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('[data-send]').classList.contains('stop'), null, { timeout: 10000 });
}

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: EXE, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.addInitScript(mockInit, { state: state(), CHUNKS, CHUNK, VERSION });
  if (process.env.MIYU_LOW === '1') {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => 2 });
      Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 4 });
    });
  }

  const wall0 = Date.now();
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const sel = document.querySelector('[data-model]');
    return !!sel && sel.options.length >= 24;
  }, null, { timeout: 10000 });
  const bootWall = Date.now() - wall0;
  const boot = await page.evaluate(() => ({
    now: Math.round(performance.now()),
    paint: performance.getEntriesByType('paint').map((x) => [x.name, Math.round(x.startTime)]),
  }));
  if (process.env.MIYU_DUMP === '1') {
    const counts = await page.evaluate(() => {
      const c = {};
      document.querySelectorAll('#app *').forEach((el) => {
        const k = el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ').join('.') : '');
        c[k] = (c[k] || 0) + 1;
      });
      return { total: document.querySelectorAll('#app *').length, top: Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 25) };
    });
    console.log(JSON.stringify(counts, null, 2));
    await browser.close();
    return;
  }
  await collect(cdp);
  const afterBoot = await snap(cdp);

  // Idle: 2 seconds with the sidebar visible, no stream.
  const idle0 = await snap(cdp);
  await page.waitForTimeout(2000);
  const idle1 = await snap(cdp);

  // Interaction: palette open/close twice. First includes lazy mount + build;
  // second proves whether node cache actually removes the rebuild cost.
  const paletteFirst0 = await snap(cdp);
  const p0 = Date.now();
  await page.click('[data-palette-open]');
  await page.waitForSelector('.palette.on', { timeout: 4000 });
  const paletteFirstWall = Date.now() - p0;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const paletteFirst1 = await snap(cdp);
  const paletteSecond0 = await snap(cdp);
  const p1 = Date.now();
  await page.click('[data-palette-open]');
  await page.waitForSelector('.palette.on', { timeout: 4000 });
  const paletteSecondWall = Date.now() - p1;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const paletteSecond1 = await snap(cdp);

  // Stream: N turns, 20k chars each, to include DOM trimming.
  const turns = [];
  for (let n = 0; n < TURNS; n += 1) {
    await collect(cdp);
    const before = await snap(cdp);
    const t0 = Date.now();
    await page.evaluate(() => {
      const input = document.querySelector('[data-input]');
      input.value = '性能测试';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.click('[data-send]');
    await waitTurn(page);
    await collect(cdp);
    const after = await snap(cdp);
    const chars = await page.evaluate(() => Array.from(document.querySelectorAll('.stream .txt')).map((x) => x.textContent.length).filter(Boolean).slice(-1)[0] || 0);
    turns.push({
      wallMs: Date.now() - t0,
      chars,
      ...delta(before, after),
      streamBlocks: await page.evaluate(() => document.querySelectorAll('.stream-block').length),
      nodes: after.nodes,
    });
  }

  const final = await snap(cdp);
  const errors = await page.evaluate(() => window.__miyuPerf.errors.slice());
  const historyChars = await page.evaluate(() => window.__miyuPerf.historyChars.slice());
  const result = {
    at: new Date().toISOString(),
    version: VERSION,
    low: process.env.MIYU_LOW === '1',
    bootWall,
    boot,
    afterBoot: {
      taskMs: Math.round(afterBoot.task * 1000),
      scriptMs: Math.round(afterBoot.script * 1000),
      layoutMs: Math.round(afterBoot.layout * 1000),
      styleMs: Math.round(afterBoot.style * 1000),
      heap: afterBoot.heap,
      nodes: afterBoot.nodes,
    },
    idle2s: delta(idle0, idle1),
    paletteFirst: { wallMs: paletteFirstWall, ...delta(paletteFirst0, paletteFirst1) },
    paletteSecond: { wallMs: paletteSecondWall, ...delta(paletteSecond0, paletteSecond1) },
    turns,
    historyChars,
    final: { heap: final.heap, nodes: final.nodes },
    errors,
  };
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  return result;
}

const result = await run();
writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
