import * as core from "../core/index.js";
import * as errs from "../lib/errors/index.js";
import { createSpawner } from "../lib/worker/spawn.js";
import * as storeConfig from "../services/store.config/index.js";
import * as modelCatalog from "../services/model.catalog/index.js";
import * as transportLocal from "../services/transport.local/index.js";
import * as transportGateway from "../services/transport.gateway/index.js";
import * as toolExecutor from "../services/tool.executor/index.js";
import * as browserTabs from "../services/browser.tabs/index.js";
import * as screenVision from "../services/screen.vision/index.js";
import * as netFetch from "../services/net.fetch/index.js";
import * as agentScheduler from "../services/agent.scheduler/index.js";
import * as agentLoop from "../services/agent.loop/index.js";
import * as sessionTurn from "../services/session.turn/index.js";
import * as relayClient from "../services/relay.client/index.js";
import { askConfirm, rejectConfirms, resolveConfirm } from "./background-helpers.js";
import { createAttach } from "./background/attach.js";
import { registerMenus } from "./background/menus.js";
import { installRedirectGuard } from "./background/redirect-guard.js";
const api = typeof browser !== "undefined" ? browser : (typeof chrome !== "undefined" ? chrome : null);
if (!api) throw new Error("这个环境没有 WebExtension runtime");
const log = core.createLog({ scope: "bg", level: "info" });
const netGuard = installRedirectGuard(api, api.runtime.getURL(netFetch.manifest.worker));
if (!netGuard) log.error("net redirect guard missing: worker network disabled", { worker: netFetch.manifest.worker });

// 最后一道兜底：任何漏掉 catch 的 Promise 拒绝都要进日志。
// 没有这一层时，后台里一个未处理的拒绝在 Firefox 上只留一条控制台警告，
// 扩展照常跑，用户看到的是“某件事没发生”而没有任何线索。
if (typeof self !== "undefined" && typeof self.addEventListener === "function") {
  self.addEventListener("unhandledrejection", (ev) => {
    const r = ev && ev.reason;
    log.error("unhandledrejection", { message: String((r && r.message) || r || ""), code: String((r && r.code) || "") });
  });
}

const clock = core.createClock();
const host = core.createKernel({
  name: "background",
  clock,
  log,
  spawn: createSpawner({ platform: { browser: api }, allowWorker: Boolean(netGuard) }),
  platform: {
    browser: api,
    storage: api.storage.local,
    seed: readSeed,
    confirm: askConfirm,
  },
  services: [
    storeConfig, modelCatalog, transportLocal, transportGateway,
    toolExecutor, browserTabs, netFetch, screenVision, agentScheduler,
    agentLoop, sessionTurn, relayClient,
  ],
});
async function readSeed() {
  try {
    const res = await fetch(api.runtime.getURL("seed.json"), { cache: "no-store" });
    if (!res.ok) return null;
    const j = await res.json();
    return j && typeof j === "object" ? j : null;
  } catch (e) {
    log.warn("seed read failed", { stage: "seed", code: (e && e.code) || "E_NET", traceId: (e && e.traceId) || "" });
    return null;
  }
}
let cfg = {};
let relayStarted = false;
let panelGen = 0;
const health = { lastError: null };
function noteHealth(stage, e) {
  const err = core.isMiyu(e) ? e : errs.coerce(e);
  health.lastError = {
    stage: String(stage || ""),
    code: String(err.code || "E_INTERNAL"),
    message: String(err.message || err || "未知错误"),
    at: Date.now(),
  };
}
function clearHealth(stage) {
  if (health.lastError && health.lastError.stage === stage) health.lastError = null;
}
function maybeRelay() {
  if (relayStarted || !cfg.relayToken) return;
  relayStarted = true;
  host.api("relay.client").start();
}
async function loadCfg() {
  try {
    cfg = await host.api("store.config").load();
    clearHealth("config");
  } catch (e) {
    log.error("config load failed", { code: errs.coerce(e).code });
    noteHealth("config", e);
    cfg = host.api("store.config").get();
  }
  const pr = host.api("model.catalog").pruneLanes(cfg, cfg.lanes || []);
  if (pr.dropped.length && pr.lanes.length) {
    try { cfg = await host.api("store.config").save({ lanes: pr.lanes }); }
    catch (e) { log.warn("lanes repair failed", { code: errs.coerce(e).code }); }
  }
  maybeRelay();
  return cfg;
}
async function saveCfg(patch) {
  const next = await host.api("store.config").save(patch);
  cfg = next;
  if (patch && ("ocBase" in patch || "ocKey" in patch)) {
    clearHealth("oc");
    host.api("model.catalog").clearOcModels();
    host.api("transport.local").clearCaches();
  }
  if (patch && ("key" in patch || "zenKey" in patch || "openrouterKey" in patch || "baseUrl" in patch || "ocKey" in patch)) {
    host.api("transport.gateway").forgetDowngrades();
  }
  maybeRelay();
  return next;
}
async function syncOc() {
  const local = host.api("transport.local");
  const catalog = host.api("model.catalog");
  // 兜底取 store.config 的 OC_BASE（它就是 contracts/config.json 的
  // fields.ocBase.def），不在这里再写一份地址：两处字面量改一边漏一边时，
  // 表现是设置页有地址、模型列表永远空，且不报任何错。
  const base = cfg.ocBase || storeConfig.OC_BASE;
  if (!cfg.ocKey) {
    clearHealth("oc");
    return { ok: false, n: 0, why: "还没填本机密码" };
  }
  try {
    let got = await local.listModels(base, cfg.ocKey);
    // v2 原生 /api/model 冷启动第一枪可能回空 data；等一拍再拉一次，
    // 避免扩展比本机服务先起来时把模型池误判成“全不可用”。
    if (!got.models.length) {
      await clock.sleep(350);
      got = await local.listModels(base, cfg.ocKey);
    }
    const n = catalog.setOcModels(got.models);
    if (!n) return { ok: false, n: 0, why: "服务端列出的模型都不可用" };
    clearHealth("oc");
    const pr = catalog.pruneLanes(cfg, cfg.lanes || []);
    if (pr.dropped.length) await saveCfg({ lanes: pr.lanes });
    return { ok: true, n, directory: got.directory, dropped: pr.dropped, auto: pr.auto };
  } catch (e) {
    const err = core.isMiyu(e) ? e : errs.coerce(e);
    noteHealth("oc", err);
    return { ok: false, n: 0, why: errs.presentText(err) };
  }
}
function attach(rawPort) {
  return createAttach({
    nextGen: () => ++panelGen,
    currentGen: () => panelGen,
    host,
    ready,
    log,
    getCfg: () => cfg,
    saveCfg,
    syncOc,
    getHealth: () => health,
    resolveConfirm,
    rejectConfirms,
  }, rawPort);
}
api.runtime.onConnect.addListener((p) => {
  if (p.name !== "miyu-panel") return;
  try {
    attach(p);
  } catch (e) {
    log.error("attach failed", { code: errs.coerce(e).code, message: String(e && e.message) });
  }
});
api.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg || !msg.__miyu) return false;
  if (msg.op === "hello") {
    respond({ ok: true, data: { seen: !!(sender && sender.tab) } });
    return false;
  }
  // 可信动作：页面里拿不到 isTrusted，只能由这层代投。
  // 拿不到特权层就如实说"没有"，页面那边会永久降级到合成事件，不再反复试。
  if (msg.op === "trusted") {
    const tabId = sender && sender.tab && sender.tab.id;
    if (!tabId) { respond({ ok: false, why: "这条消息不来自标签页" }); return false; }
    const t = api.xenoTrusted;
    if (!t) { respond({ ok: false, why: "这个浏览器里没有特权层（experiments 没开）" }); return false; }
    const kind = String(msg.kind || "");
    const a = msg.args || {};
    const run = kind === "mouse" ? t.mouse(tabId, a.x, a.y, a.button, a.count, a.modifiers)
      : kind === "key" ? t.key(tabId, a.keyCode, a.charCode, a.modifiers)
        : kind === "text" ? t.text(tabId, a.text)
          : Promise.resolve({ ok: false, why: "不知道要投什么：" + kind });
    Promise.resolve(run).then((r) => respond(r || { ok: false, why: "特权层没回结果" }), (e) => respond({ ok: false, why: String((e && e.message) || e) }));
    return true; // 异步回
  }
  return false;
});
// 面板可能在 boot/loadCfg 完成前拨过来：依赖 cfg 的处理器先等 ready，避免空池/空配置开跑。
const ready = host.boot().then(() => loadCfg()).catch((e) => {
  noteHealth("boot", e);
  throw e;
});
ready.catch((e) => log.error("boot failed", { message: String(e && e.message) }));
ready.then(() => registerMenus({ api, ready, host, log })).catch((e) => log.warn("menus", { message: String(e && e.message) }));
ready.then(() => syncOc()).catch((e) => {
  noteHealth("oc", e);
  log.warn("oc sync failed", { code: errs.coerce(e).code });
});
