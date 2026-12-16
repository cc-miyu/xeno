from __future__ import annotations

ACTION_HTML = """<!doctype html>
<meta charset="utf-8">
<title>Miyu R5-A action page</title>
<style>body{height:3000px;font:16px sans-serif;padding:16px}#late-slot{min-height:20px}</style>
<button id="btn">主按钮</button>
<input id="input" aria-label="测试输入">
<div id="late-slot"></div>
<iframe id="frame" title="frame" src="/frame" width="320" height="90"></iframe>
<script>
window.__clicked = 0;
document.querySelector("#btn").addEventListener("click", () => { window.__clicked += 1; });
setTimeout(() => {
  const el = document.createElement("div");
  el.id = "late";
  el.textContent = "late ok";
  document.querySelector("#late-slot").appendChild(el);
}, 350);
</script>
"""

FRAME_HTML = """<!doctype html>
<meta charset="utf-8">
<title>Miyu R5-A frame</title>
<button id="in-frame">iframe 按钮</button>
<script>
document.querySelector("#in-frame").addEventListener("click", () => {
  parent.__frameClicked = (parent.__frameClicked || 0) + 1;
});
</script>
"""


PROBE_BG = """// 只在验收副本里存在：启动后打开 probe.html。
browser.tabs.create({ url: browser.runtime.getURL("probe.html") }).catch(() => {});
"""


PROBE_PAGE = r"""// 只在验收副本里存在：走真实 panel bus 调 browser_fetch，再打开 sidebar.html。
const PORT = __PORT__;
const V = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(port, id, op, args, ms) {
  return new Promise((resolve, reject) => {
    let timer = setTimeout(() => {
      cleanup();
      reject(new Error("probe timeout: " + op));
    }, ms);
    const cleanup = () => {
      clearTimeout(timer);
      try { port.onMessage.removeListener(onMsg); } catch (e) {}
    };
    const onMsg = (m) => {
      if (!m || m.id !== id) return;
      cleanup();
      if (m.ok === false || m.error) {
        let text = "";
        try { text = String(JSON.stringify(m.error || m) || ""); } catch (e) {
          try { text = String((m.error && m.error.message) || m.error || m); } catch (e2) { text = ""; }
        }
        reject(text || ("probe request failed: " + String(m && m.id || "?")));
      } else resolve(m.data == null ? null : m.data);
    };
    port.onMessage.addListener(onMsg);
    port.postMessage({ v: V, id, op, args: args || {}, deadline: Date.now() + ms });
  });
}

async function post(out) {
  await fetch("http://127.0.0.1:" + PORT + "/r5a", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(out),
  });
}

(async () => {
  const out = {
    phase: "probe",
    at: new Date().toISOString(),
    version: browser.runtime.getManifest().version,
    actions: {},
  };
  let port = null;
  let seq = 0;
  const tool = (name, args, ms = 10000, tabId) => request(port, "tool-" + (++seq), "tool", { name, args, tabId }, ms);
  const note = (kind, got) => {
    out.actions[kind] = {
      ok: true,
      text: String((got && got.text) || "").slice(0, 300),
      ms: Number((got && got.ms) || 0),
      meta: (got && got.meta) || null,
    };
  };
  const waitComplete = async (tabId, wantUrl) => {
    for (let i = 0; i < 40; i += 1) {
      const info = await browser.tabs.get(tabId);
      const atUrl = !wantUrl || String(info.url || "").startsWith(wantUrl);
      if (info && info.status === "complete" && atUrl) return info;
      await sleep(150);
    }
    throw new Error("action page 加载超时：" + String((await browser.tabs.get(tabId)).url || ""));
  };
  try {
    await sleep(350);
    port = browser.runtime.connect({ name: "miyu-panel" });
    out.bus = true;
    const got = await request(port, "fetch-1", "tool", {
      name: "browser_fetch",
      args: { url: "http://127.0.0.1:" + PORT + "/hello", max_chars: 4000 },
    }, 30000);
    out.fetch = {
      text: String((got && got.text) || "").slice(0, 4000),
      meta: (got && got.meta) || null,
      ms: (got && got.ms) || null,
    };

    // 动作级 E2E：真实网页里的点击、输入、滚动、等待、同源 iframe。
    const actionUrl = "http://127.0.0.1:" + PORT + "/action";
    const actionTab = await browser.tabs.create({ url: actionUrl, active: true });
    await waitComplete(actionTab.id, actionUrl);
    // headless 下新标签不一定真的拿到前台；显式切一次，别让 browser_read 读到 probe.html。
    const at = await browser.tabs.get(actionTab.id);
    out.actionTab = { id: at.id, url: at.url, active: !!at.active };
    out.switch = await tool("browser_tab", { action: "switch", id: actionTab.id });
    out.tabsAfterSwitch = (await browser.tabs.query({ currentWindow: true })).map((t) => ({ id: t.id, url: t.url, active: !!t.active }));
    const read = await tool("browser_read", { compact: true, max_chars: 800 }, 10000, actionTab.id);
    note("read", read);
    const input = /([0-9]+)\.\s+[^\n]*测试输入/.exec(String((read && read.text) || ""));
    if (!input) throw new Error("动作页 read 没找到测试输入编号：" + String((read && read.text) || ""));
    note("click", await tool("browser_act", { action: "click", selector: "#btn" }, 10000, actionTab.id));
    note("type", await tool("browser_type", { idx: Number(input[1]), text: "miyu-e2e" }, 10000, actionTab.id));
    note("wait", await tool("browser_wait", { selector: "#late", timeout_ms: 2000 }, 10000, actionTab.id));
    note("frame", await tool("browser_act", { action: "click", selector: "#in-frame" }, 10000, actionTab.id));
    note("scroll", await tool("browser_scroll", { direction: "down", pages: 1 }, 10000, actionTab.id));
    const proof = await tool("browser_eval", {
      code: "return JSON.stringify({clicked: window.__clicked || 0, typed: document.querySelector('#input').value, scrolled: window.scrollY, late: !!document.querySelector('#late'), frame: window.__frameClicked || 0})",
      max_chars: 800,
    }, 10000, actionTab.id);
    note("proof", proof);
    out.values = JSON.parse(String((proof && proof.text) || "{}"));
    if (out.values.clicked !== 1 || out.values.typed !== "miyu-e2e" || out.values.late !== true
      || out.values.frame !== 1 || out.values.scrolled <= 0) {
      throw new Error("动作结果不符：" + JSON.stringify(out.values));
    }

    const tab = await browser.tabs.create({ url: browser.runtime.getURL("sidebar.html") });
    await sleep(3200);
    const info = await browser.tabs.get(tab.id);
    out.sidebar = {
      status: info.status || "",
      title: info.title || "",
      url: info.url || "",
    };
  } catch (e) {
    out.error = String((e && e.stack) || e);
  } finally {
    if (port) try { port.disconnect(); } catch (e) {}
  }
  try { await post(out); } catch (e) {}
})();
"""
