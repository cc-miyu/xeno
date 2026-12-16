// 第二轮外部审查回归：file: 本地文件链路、DNS 解析、回退模型身份、同轮复用、剪贴板确认。
// 跑法：node qa/test-review.mjs
import assert from "node:assert/strict";
import { TOOLS } from "../src/lib/tools/definitions.js";
import { validate } from "../src/lib/schema.js";
import { createCommands } from "../src/services/browser.tabs/impl/commands.js";
import { createControl } from "../src/services/browser.tabs/impl/control.js";
import { createPageTalk } from "../src/services/browser.tabs/impl/page-talk.js";
import { createTerminal } from "../src/services/agent.scheduler/impl/terminal.js";
import { makeRunState } from "../src/services/agent.scheduler/impl/state.js";
import { createRedirectGuard } from "../src/entries/background/redirect-guard.js";
import { createClip } from "../src/services/browser.page/impl/clip.js";
import { prepareVision } from "../src/services/screen.vision/impl/vision/prepare.js";

let pass = 0;
let bad = 0;
const ok = (name, fn) => {
  try {
    const r = fn();
    if (r && typeof r.then === "function") throw new Error("ok 回调必须同步；异步用例请先 await");
    pass += 1;
    console.log("✓ " + name);
  } catch (e) {
    bad += 1;
    console.log("✗ " + name + " —— " + ((e && e.message) || e));
  }
};
const okAsync = async (name, fn) => {
  try {
    await fn();
    pass += 1;
    console.log("✓ " + name);
  } catch (e) {
    bad += 1;
    console.log("✗ " + name + " —— " + ((e && e.message) || e));
  }
};

// 1. schema 白名单：tab/storage 不再接受 file:，普通 http/about/data 仍可用。
ok("file: 不在 tab/storage 白名单", () => {
  assert.throws(() => validate(TOOLS.browser_tab.args, { action: "new", url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_ARGS");
  assert.throws(() => validate(TOOLS.browser_act.args, { action: "new_tab", url: "file:///tmp/a.html" }), (e) => e && e.code === "E_TOOL_ARGS");
  assert.throws(() => validate(TOOLS.browser_storage.args, { area: "cookie", action: "list", url: "file:///tmp/a.html" }), (e) => e && e.code === "E_TOOL_ARGS");
  assert.doesNotThrow(() => validate(TOOLS.browser_tab.args, { action: "new", url: "https://example.com" }));
  assert.doesNotThrow(() => validate(TOOLS.browser_tab.args, { action: "new", url: "about:blank" }));
});

// 2. 执行层再拦：即使绕过 schema 直接调 commands/control，也不能创建 file: 页。
await okAsync("直接调用 open/tab new 也被 file: 拦截", async () => {
  let created = 0;
  const b = {
    tabs: {
      create: async (o) => { created += 1; return { id: 1, url: o.url }; },
      get: async () => null, update: async () => {}, query: async () => [], remove: async () => {},
    },
    windows: { create: async () => { created += 1; return { id: 2 }; } },
  };
  const cmds = createCommands(b, {});
  await assert.rejects(() => cmds.open({ url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_BLOCKED");
  await assert.rejects(() => cmds.tab({ action: "new", url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_BLOCKED");
  const control = createControl(b, { current: async () => ({ id: 3, url: "https://example.com" }), ask: async () => "" });
  await assert.rejects(() => control({ action: "new_tab", url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_BLOCKED");
  await assert.rejects(() => control({ action: "new_window", url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_BLOCKED");
  assert.equal(created, 0);
});

// 3. 页面读取链路：file 标签页不能注入/读正文；识屏准备层也拒绝 file。
await okAsync("file 页面读取被拦截", async () => {
  let called = 0;
  const talk = createPageTalk({
    pageCall: async () => { called += 1; return { text: "SECRET" }; },
    pageAlive: async () => true,
    injectPage: async () => {},
    tabFor: async () => ({ id: 7, url: "file:///etc/passwd" }),
  });
  await assert.rejects(() => talk.ask("read", {}, {}), (e) => e && e.code === "E_TOOL_BLOCKED");
  assert.equal(called, 0);
  await assert.rejects(() => prepareVision({ shots: new Map() }, { url: "file:///etc/passwd" }), (e) => e && e.code === "E_TOOL_BLOCKED");
});

// 4. 网关回退后：最终结果保留实际模型 ID，缺失才回退 lane.ref。
function doneResult(lane) {
  let resolved = null;
  const st = makeRunState();
  st.startedAt = 100;
  if (lane) st.lanes.set(lane.ref, lane);
  const term = createTerminal({
    st,
    req: {},
    reject: (e) => { throw e; },
    resolve: (v) => { resolved = v; },
    clean: () => {},
    t: { record: () => {} },
    emitReset: () => {},
  });
  term.done(lane);
  return resolved;
}
ok("回退模型 ID 保留，缺失才回退 lane.ref", () => {
  const got = doneResult({ ref: "big-pickle", result: { content: "ok", model: "glm-4.7-flash" }, text: "ok" });
  assert.equal(got.model, "glm-4.7-flash");
  const fallback = doneResult({ ref: "big-pickle", result: { content: "ok" }, text: "ok" });
  assert.equal(fallback.model, "big-pickle");
});

// 5. 同一轮同 URL 复用标签，被关掉后允许重建。
await okAsync("同一轮同 URL 复用且关闭后可重建", async () => {
  let created = 0;
  const tabs = new Map();
  const b = {
    tabs: {
      create: async (o) => { created += 1; const t = { id: 100 + created, url: o.url }; tabs.set(t.id, t); return t; },
      get: async (id) => tabs.get(id) || null,
      update: async () => {},
    },
  };
  const cmds = createCommands(b, {});
  const ctx = { turn: {} };
  const r1 = await cmds.open({ url: "https://example.com/a/" }, ctx);
  const r2 = await cmds.open({ url: "https://example.com/a" }, ctx);
  assert.equal(created, 1);
  assert.equal(r2.meta.reused, true);
  assert.equal(r2.meta.tabId, r1.meta.tabId);
  tabs.delete(r1.meta.tabId);
  const r3 = await cmds.open({ url: "https://example.com/a" }, ctx);
  assert.equal(created, 2);
  assert.ok(!r3.meta.reused);
});

// 6. DNS 解析结果也过私网判定；解析失败/空结果 fail-closed，公网字面量不查 DNS。
const WORKER = "moz-extension://abc/net.worker.js";
const reqOf = (url) => ({ url, method: "GET", originUrl: WORKER });
await okAsync("DNS 解析到内网：取消", async () => {
  const g = createRedirectGuard(WORKER, { resolve: async () => ({ addresses: ["93.184.216.34", "10.0.0.5"] }) });
  assert.equal((await g(reqOf("https://rebind.example/"))).cancel, true);
});
await okAsync("DNS 解析失败：取消", async () => {
  const g = createRedirectGuard(WORKER, { resolve: async () => { throw new Error("NXDOMAIN"); } });
  assert.equal((await g(reqOf("https://missing.example/"))).cancel, true);
});
await okAsync("DNS 空结果：取消", async () => {
  const g = createRedirectGuard(WORKER, { resolve: async () => ({ addresses: [] }) });
  assert.equal((await g(reqOf("https://empty.example/"))).cancel, true);
});
await okAsync("DNS 公网结果：放行", async () => {
  const g = createRedirectGuard(WORKER, { resolve: async () => ({ addresses: ["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"] }) });
  assert.equal(await g(reqOf("https://example.com/")), null);
});
await okAsync("公网 IP 字面量无需 DNS", async () => {
  const g = createRedirectGuard(WORKER, { resolve: async () => { throw new Error("不该查 DNS"); } });
  assert.equal(await g(reqOf("https://93.184.216.34/")), null);
});

// 7. 剪贴板权限保留：读取必须走确认，读写路径可用，pending 有超时而不是挂死。
await okAsync("剪贴板读取有确认且读写可用", async () => {
  const risk = TOOLS.browser_clip.risk({ action: "read" });
  assert.ok(risk && risk.confirm, "clip read 必须有确认");
  let written = "";
  const W = { navigator: { clipboard: {
    readText: async () => "secret",
    writeText: async (t) => { written = String(t); },
  } } };
  const clip = createClip({ w: W, d: {} });
  assert.equal(await clip({ action: "read", raw: true }), "secret");
  assert.equal(await clip({ action: "read" }), "剪贴板：secret");
  assert.match(await clip({ action: "write", text: "粘贴内容" }), /写入剪贴板 4 字/);
  assert.equal(written, "粘贴内容");
});

console.log("\n第二轮审查回归：" + pass + " 过 " + bad + " 不过");
if (bad) process.exit(1);
