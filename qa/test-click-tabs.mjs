import { createTabs } from "../src/services/browser.tabs/index.js";
import { clickMayOpenTab, newTabs } from "../src/services/browser.tabs/impl/click-tabs.js";

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};

// 纯判据：只有可能打开新标签页的动作才进入前後观察。
ok("click 会观察新标签页", clickMayOpenTab("click", {}));
ok("act click 会观察新标签页", clickMayOpenTab("act", { action: "click" }));
ok("type submit 会观察新标签页", clickMayOpenTab("type", { submit: true }));
ok("普通 type 不观察", !clickMayOpenTab("type", {}));
ok("read 不观察", !clickMayOpenTab("read", {}));

const baseTabs = () => [{ id: 1, url: "https://search.bilibili.com/all?keyword=x", title: "搜索结果", active: true }];

function fakeBrowser(initial, onMessage) {
  const tabs = initial.map((t) => ({ ...t }));
  const calls = { query: 0, update: [], sent: [] };
  const b = {
    tabs: {
      async query() { calls.query += 1; return tabs.map((t) => ({ ...t })); },
      async get(id) { const t = tabs.find((x) => x.id === id); return t ? { ...t } : null; },
      async update(id, patch) {
        calls.update.push([id, patch]);
        for (const t of tabs) {
          if (t.id === id) Object.assign(t, patch);
        }
        if (patch.active) for (const t of tabs) if (t.id !== id) t.active = false;
        return tabs.find((x) => x.id === id) || null;
      },
      async sendMessage(id, msg) {
        calls.sent.push({ id, msg });
        return onMessage(id, msg, tabs);
      },
    },
  };
  return { b, tabs, calls };
}

const quiet = "点了 \"立即观看\"\n【变化】观察窗 250ms 内未检出（DOM 节点/属性/文本 + 输入框取值 + URL + 标题）\n（发起时已标注预期：链接已触发，页面会跳转，这一帧可能还没换页）";
const clickArg = { by_text: "立即观看" };

// 1. 点击后新开后台标签页：回执点名新页、切过去，下一步 read 落新页。
{
  const { b, tabs, calls } = fakeBrowser(baseTabs(), async (id, msg, list) => {
    if (msg.op !== "click") return { ok: true, data: { text: "正文" } };
    list.push({ id: 2, url: "https://www.bilibili.com/bangumi/play/ss21213", title: "", active: false });
    return { ok: true, data: { text: quiet } };
  });
  const svc = createTabs(b);
  const out = await svc.ask("click", clickArg, { tabId: 1 });
  ok("后台新标签页写进回执", /【新标签页】点击新开了标签页 \[2\] https:\/\/www\.bilibili\.com\/bangumi\/play\/ss21213（已切到这一页）/.test(out.text), out.text);
  ok("回执提示下一步读新页", /下一步 read 读新页，不要还在旧页重复点/.test(out.text), out.text);
  ok("新标签页被切到前台", calls.update.some(([id, p]) => id === 2 && p.active === true), JSON.stringify(calls.update));
  ok("原搜索页不再 active", tabs.find((x) => x.id === 1).active === false);
  ok("meta 指向新标签页", out.meta && out.meta.tabId === 2 && out.meta.newTabs && out.meta.newTabs.length === 1);
}

// 2. 新标签页已经被浏览器切到前台：不重复调 update，回执说明已是当前页。
{
  const { b, calls } = fakeBrowser(baseTabs(), async (id, msg, list) => {
    if (msg.op !== "click") return { ok: true, data: { text: "正文" } };
    for (const t of list) t.active = false;
    list.push({ id: 3, url: "https://www.bilibili.com/bangumi/play/ss21213", title: "", active: true });
    return { ok: true, data: { text: quiet } };
  });
  const svc = createTabs(b);
  const out = await svc.ask("click", clickArg, { tabId: 1 });
  ok("已激活的新页不重复切页", calls.update.length === 0, JSON.stringify(calls.update));
  ok("回执写明已是当前页", /（已是当前页）/.test(out.text), out.text);
}

// 3. 一次点击开出多个新页：不替模型猜，列出 id 让它自己 switch。
{
  const { b, calls } = fakeBrowser(baseTabs(), async (id, msg, list) => {
    if (msg.op !== "click") return { ok: true, data: { text: "正文" } };
    list.push({ id: 4, url: "https://example.com/a", title: "", active: false });
    list.push({ id: 5, url: "https://example.com/b", title: "", active: false });
    return { ok: true, data: { text: quiet } };
  });
  const svc = createTabs(b);
  const out = await svc.ask("click", clickArg, { tabId: 1 });
  ok("多个新页全部列进回执", /\[4\] https:\/\/example\.com\/a.*\[5\] https:\/\/example\.com\/b/.test(out.text), out.text);
  ok("多个新页不自动切页", calls.update.length === 0 && /browser_tab switch <id>/.test(out.text), out.text);
}

// 4. 新标签页异步登记（点击返回后才出现）：短轮询要抓住它。
{
  const { b, calls } = fakeBrowser(baseTabs(), async (id, msg, list) => {
    if (msg.op !== "click") return { ok: true, data: { text: "正文" } };
    setTimeout(() => list.push({ id: 6, url: "https://www.bilibili.com/bangumi/play/ss21213", title: "", active: false }), 20);
    return { ok: true, data: { text: quiet } };
  });
  const svc = createTabs(b);
  const out = await svc.ask("click", clickArg, { tabId: 1 });
  ok("异步新页被轮询抓到", /【新标签页】.*\[6\]/.test(out.text), out.text);
  ok("异步新页被切到前台", calls.update.some(([id, p]) => id === 6 && p.active === true), JSON.stringify(calls.update));
}

// 5. 没有新页的点击：原样返回页面回执，不伪造新标签页。
{
  const { b } = fakeBrowser(baseTabs(), async () => ({ ok: true, data: { text: quiet } }));
  const svc = createTabs(b);
  const out = await svc.ask("click", clickArg, { tabId: 1 });
  ok("没有新页时不伪造新标签页", out.text === quiet, out.text);
  ok("没有新页时 meta 未被污染", !out.meta, JSON.stringify(out.meta));
}

// 6. 只读动作不走标签观察。
{
  const { b, calls } = fakeBrowser(baseTabs(), async () => ({ ok: true, data: { text: "正文" } }));
  const svc = createTabs(b);
  const out = await svc.ask("read", {}, { tabId: 1 });
  ok("read 原样返回", out.text === "正文", out.text);
  ok("read 不额外查标签列表", calls.query === 0, String(calls.query));
}

// 纯 diff 工具
{
  const before = [{ id: 1 }, { id: 2 }];
  const after = [{ id: 1 }, { id: 2 }, { id: 3 }];
  ok("newTabs 只挑新增 id", newTabs(before, after).map((t) => t.id).join(",") === "3");
}

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);