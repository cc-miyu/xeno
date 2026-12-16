import { JSDOM } from "jsdom";
import { createHub } from "../src/services/browser.page/impl/hub.js";
import { makeWait } from "../src/services/browser.page/impl/wait.js";
import { makeDiff } from "../src/services/browser.page/impl/diff.js";
import { createDom } from "../src/services/browser.page/impl/dom.js";
import { isShown, makeCandidates } from "../src/services/browser.page/impl/read.js";

// 事件网络：#86 —— 一个 MutationObserver 服务所有订阅者，各带 need 过滤；
// wait 不再 200ms 轮询；diff 不再自己 new MutationObserver。
let bad = 0;
const ok = (name, cond, extra) => { if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); } else console.log("✓ " + name); };
const R = { left: 10, top: 10, width: 80, height: 20, right: 90, bottom: 30, x: 10, y: 10 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup(html) {
  const dom = new JSDOM("<!doctype html><html><body>" + html + "</body></html>");
  const w = dom.window;
  const d = w.document;
  const mock = () => {
    for (const el of d.querySelectorAll("*")) {
      el.getBoundingClientRect = () => R;
      el.scrollIntoView = () => {};
    }
  };
  mock();
  return { w, d, mock };
}

// 1. hub：按 need 过滤——只订 class 的订阅者收不到 aria-expanded 变化
{
  const { w, d } = setup("<div id='a' class='x'></div>");
  const hub = createHub(d);
  const gotA = [];
  const gotB = [];
  const offA = hub.subscribe({ attrs: ["class"] }, (list) => gotA.push(...list.map((m) => m.type + ":" + m.attributeName)));
  const offB = hub.subscribe({ attrs: ["aria-expanded"] }, (list) => gotB.push(...list.map((m) => m.type + ":" + m.attributeName)));
  const el = d.getElementById("a");
  el.setAttribute("class", "y");
  await sleep(0);
  ok("订 class 的收到 class 变化", gotA.includes("attributes:class"), JSON.stringify(gotA));
  ok("订 aria-expanded 的收不到 class 变化", !gotB.some((x) => x.includes("class")), JSON.stringify(gotB));
  gotB.length = 0;
  el.setAttribute("aria-expanded", "true");
  await sleep(0);
  ok("订 aria-expanded 的收到它", gotB.includes("attributes:aria-expanded"), JSON.stringify(gotB));
  offA(); offB();
  ok("全部退订后订阅者为 0", hub.size() === 0);
}

// 2. hub：一个订阅者抛错只进它自己的 onError，另一个照常收到
{
  const { d } = setup("<div id='b'></div>");
  const hub = createHub(d);
  let err = 0;
  let other = 0;
  const off1 = hub.subscribe({ attrs: ["class"], onError: () => { err += 1; } }, () => { throw new Error("boom"); });
  const off2 = hub.subscribe({ attrs: ["class"] }, () => { other += 1; });
  d.getElementById("b").setAttribute("class", "z");
  await sleep(0);
  ok("抛错的订阅者走自己的 onError", err === 1, "err=" + err);
  ok("别的订阅者不受影响", other === 1, "other=" + other);
  off1(); off2();
}

// 3. hub：多个订阅者同时在用的只有 1 个热观察者 + 1 个属性观察者（不再一人一个）
{
  const { w, d } = setup("<div id='c'></div>");
  let active = 0;
  let made = 0;
  const Real = w.MutationObserver;
  w.MutationObserver = function (fn) {
    made += 1; active += 1;
    const o = new Real(fn);
    const off = o.disconnect.bind(o);
    let on = true;
    o.disconnect = () => { if (on) { on = false; active -= 1; } off(); };
    return o;
  };
  const hub = createHub(d);
  const offs = [
    hub.subscribe({ attrs: ["class"] }, () => {}),
    hub.subscribe({ attrs: ["aria-expanded", "hidden"] }, () => {}),
    hub.subscribe({ attrs: ["class", "disabled"] }, () => {}),
  ];
  ok("三个订阅者同时在用 2 个 observer（热 + 属性）", active === 2, "active=" + active + " made=" + made);
  ok("属性的并集变化时只重建那一个属性观察者", made <= 5, "made=" + made);
  offs.forEach((f) => f());
  ok("退完 observer 全断开、订阅者为 0", hub.size() === 0 && active === 0, "active=" + active);
  w.MutationObserver = Real;
}

// 4. wait：文字出现立刻回来（不等 200ms 节流），并清理订阅者/定时器
{
  const { w, d, mock } = setup("<p>加载中</p>");
  const c = createDom({ w, d });
  c.renumber();
  const hub = createHub(d);
  const waitFor = makeWait({ d, hub, deepAll: c.deepAll, shown: isShown, bodyText: c.bodyText, candidates: makeCandidates(c.renumber) });
  const t0 = Date.now();
  const p = waitFor({ text: "完成", timeout_ms: 3000 }, { stop: () => false });
  setTimeout(() => { const n = d.createElement("p"); n.textContent = "完成"; d.body.appendChild(n); mock(); }, 20);
  const out = await p;
  const spent = Date.now() - t0;
  ok("等到了文字", /等到了文字「完成」/.test(out), out);
  ok("DOM 一变立刻判（<150ms，旧实现固定节流 200ms）", spent < 150, "spent=" + spent + "ms");
  ok("结束后订阅已退掉", hub.size() === 0, "size=" + hub.size());
}

// 5. wait：选择器出现；超时是 E_TIMEOUT
{
  const { w, d, mock } = setup("<div id='root'></div>");
  const c = createDom({ w, d });
  const hub = createHub(d);
  const waitFor = makeWait({ d, hub, deepAll: c.deepAll, shown: isShown, bodyText: c.bodyText, candidates: makeCandidates(c.renumber) });
  const p = waitFor({ selector: ".done", timeout_ms: 2000 }, { stop: () => false });
  setTimeout(() => { const n = d.createElement("div"); n.className = "done"; d.getElementById("root").appendChild(n); mock(); }, 20);
  const out = await p;
  ok("等到了选择器", /等到了选择器 \.done/.test(out), out);
  let err = null;
  try { await waitFor({ text: "永远不出现", timeout_ms: 120 }, { stop: () => false }); } catch (e) { err = e; }
  ok("超时报 E_TIMEOUT", !!err && err.code === "E_TIMEOUT", err && err.code);
  ok("超时后订阅已退掉", hub.size() === 0);
}

// 6. wait：被取消通道叫醒当场收口（E_CANCEL），不等超时
{
  const { w, d } = setup("<p>静默</p>");
  const c = createDom({ w, d });
  const hub = createHub(d);
  const waitFor = makeWait({ d, hub, deepAll: c.deepAll, shown: isShown, bodyText: c.bodyText, candidates: makeCandidates(c.renumber) });
  let stopped = false;
  const cancels = new Set();
  const ctl = { stop: () => stopped, onCancel: (fn) => { cancels.add(fn); return () => cancels.delete(fn); } };
  const t0 = Date.now();
  const p = waitFor({ text: "不会来", timeout_ms: 5000 }, ctl);
  setTimeout(() => { stopped = true; for (const fn of Array.from(cancels)) fn(); }, 30);
  let err = null;
  try { await p; } catch (e) { err = e; }
  ok("取消当场收口 E_CANCEL", !!err && err.code === "E_CANCEL", err && err.code);
  ok("没收口要等的超时（<300ms）", Date.now() - t0 < 300, "spent=" + (Date.now() - t0) + "ms");
  ok("收口后订阅与取消监听都清干净", hub.size() === 0 && cancels.size === 0);
}

// 7. diff：挂在同一个 hub 上，结构变化 / aria-expanded / 输入框取值都能出回执
{
  const { w, d, mock } = setup("<div id='list'></div><button id='btn' aria-expanded='false'>菜单</button><input id='q'>");
  const c = createDom({ w, d });
  const hub = createHub(d);
  const withDiff = makeDiff(w, d, c.pageInfo, hub);
  const r1 = await withDiff("点了 \"菜单\"", async () => {
    d.getElementById("btn").setAttribute("aria-expanded", "true");
    return { tail: "\n（可信事件）" };
  }, 60);
  ok("diff 收到 aria-expanded → 展开了", /【变化】展开了/.test(r1) && /可信事件/.test(r1), r1);
  const r2 = await withDiff("点了 \"提交\"", async () => {
    const n = d.createElement("div"); n.textContent = "已提交"; d.getElementById("list").appendChild(n); mock();
    return undefined;
  }, 60);
  ok("diff 收到新增节点 → 增：已提交", /【变化】增：已提交/.test(r2), r2);
  const r3 = await withDiff("填了 云初令", async () => { d.getElementById("q").value = "云初令"; return undefined; }, 60);
  ok("diff 收到输入框取值变化", /框「/.test(r3) && /云初令/.test(r3), r3);
  ok("diff 收尾后订阅已退掉", hub.size() === 0, "size=" + hub.size());
}

// 8. 整合：wait 挂着时 diff 也能工作（同一 hub 两订阅者互不相干）
{
  const { w, d, mock } = setup("<p>待机</p>");
  const c = createDom({ w, d });
  const hub = createHub(d);
  const waitFor = makeWait({ d, hub, deepAll: c.deepAll, shown: isShown, bodyText: c.bodyText, candidates: makeCandidates(c.renumber) });
  const withDiff = makeDiff(w, d, c.pageInfo, hub);
  const waiting = waitFor({ text: "最终结果", timeout_ms: 2000 }, { stop: () => false });
  await sleep(5);
  ok("wait 挂着时 hub 有 1 个订阅者", hub.size() === 1, "size=" + hub.size());
  const r = await withDiff("点了", async () => {
    const n = d.createElement("p"); n.textContent = "最终结果"; d.body.appendChild(n); mock();
  }, 60);
  ok("diff 回执照常出", /增：最终结果/.test(r), r);
  const wout = await waiting;
  ok("同一个变化也叫醒了 wait", /等到了文字「最终结果」/.test(wout), wout);
  ok("两者收尾后订阅为 0", hub.size() === 0);
}

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);