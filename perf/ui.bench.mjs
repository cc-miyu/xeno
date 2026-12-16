import { firefox } from '/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.mjs';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = process.env.MIYU_FIREFOX || '/home/user/.cache/ms-playwright/firefox-1532/firefox/firefox';
const PAGE = process.env.MIYU_PAGE || 'file://' + path.join(ROOT, 'dist/sidebar.html');
const CHUNKS = 320, CHUNK = 64;
const results = [];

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

async function run() {
  const browser = await firefox.launch({ headless: true, executablePath: EXE });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(({ state, CHUNKS, CHUNK }) => {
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
    window.__miyuPerf = { calls, chats: 0, errors: [] };
    window.addEventListener('error', (e) => window.__miyuPerf.errors.push(String(e.message || e)));
    window.browser = {
      runtime: { connect: () => port, getManifest: () => ({ version: '27.3.14' }), getURL: (x) => x },
      tabs: { create() {} },
      storage: { local: { get: async () => ({}), set: async () => {} } },
    };
  }, { state: state(), CHUNKS, CHUNK });
  const t0 = Date.now();
  await page.goto(PAGE, { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const sel = document.querySelector('[data-model]');
    return !!sel && sel.options.length >= 24;
  }, null, { timeout: 10000 });
  const readyWall = Date.now() - t0;
  const boot = await page.evaluate(() => ({
    now: performance.now(),
    dcl: performance.timing.domContentLoadedEventEnd - performance.timing.navigationStart,
    load: performance.timing.loadEventEnd - performance.timing.navigationStart,
    paint: performance.getEntriesByType('paint').map((x) => [x.name, Math.round(x.startTime)]),
    nodes: document.querySelectorAll('*').length,
    calls: window.__miyuPerf.calls.slice(),
  }));
  // 流式：输入并点击发送，记录第一个字和最后一字，以及长任务。
  await page.evaluate(() => {
    window.__stream = { first: 0, end: 0, start: performance.now(), long: [] };
    try {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__stream.long.push(Math.round(e.duration)); })
        .observe({ type: 'longtask', buffered: true });
    } catch (e) { /* Firefox 可能不暴露 longtask */ }
    const input = document.querySelector('[data-input]');
    input.value = '性能测试';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-send]');
  await page.waitForFunction(() => {
    const t = document.querySelector('.stream .txt');
    if (t && t.textContent.length && !window.__stream.first) window.__stream.first = performance.now();
    const len = t ? t.textContent.length : 0;
    if (len >= 20000) { window.__stream.end = performance.now(); return true; }
    return false;
  }, null, { timeout: 15000 });
  const stream = await page.evaluate(() => ({
    first: Math.round(window.__stream.first - window.__stream.start),
    end: Math.round(window.__stream.end - window.__stream.start),
    chars: document.querySelector('.stream .txt').textContent.length,
    blocks: document.querySelectorAll('.stream-block').length,
    long: window.__stream.long.slice(0, 10),
    calls: window.__miyuPerf.calls.slice(),
    errors: window.__miyuPerf.errors.slice(),
  }));
  results.push({ readyWall, boot, stream });
  console.log(JSON.stringify({ readyWall, boot, stream }, null, 2));
  await browser.close();
}
await run();
writeFileSync(new URL('./ui-results.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), results }, null, 2) + '\n');
