import { JSDOM } from "jsdom";
import { createDom } from "../src/services/browser.page/impl/dom.js";
import { createActions } from "../src/services/browser.page/impl/actions.js";

let bad = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { bad += 1; console.log("✗ " + name + "\n  得到 " + JSON.stringify(got) + "\n  期望 " + JSON.stringify(want)); }
  else console.log("✓ " + name);
};
const ok = (name, cond, extra) => { if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); } else console.log("✓ " + name); };

// 桩要跟真 withDiff 同一套契约：await fn()，并且只把 {tail} 拼到回执后面。
// 之前这里是同步 fn()，动作层改成 async 之后，抛错变成了没人接的 rejection ——
// 桩比实现松，测试就会替实现掩盖错误（这正是遮蔽检测失效的原因）。
const withDiff = async (say, fn) => {
  const body = await fn();
  const tail = body && typeof body === "object" && typeof body.tail === "string" ? body.tail : "";
  return say + tail;
};

function setup(html) {
  const dom = new JSDOM("<body>" + html + "</body>");
  const d = dom.window.document;
  const rect = (l, t, w, h) => ({ left: l, top: t, width: w, height: h, right: l + w, bottom: t + h, x: l, y: t });
  for (const el of d.querySelectorAll("*")) {
    el.getBoundingClientRect = () => rect(100, 50, 80, 20);
    el.scrollIntoView = () => {};
  }
  const created = createDom({ w: dom.window, d });
  return { dom: dom.window, d, created, acts: createActions(created, withDiff) };
}

// 1. 完整指针序列：真实点击是 pointerover→…→pointerdown→mousedown→pointerup→mouseup→click
{
  const { d, created, acts } = setup("<button id='b'>提交</button>");
  created.renumber();
  const btn = d.getElementById("b");
  const seen = [];
  for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
    btn.addEventListener(t, () => seen.push(t));
  }
  await acts.click({ idx: 1 });
  eq("事件序列完整且有序", seen, ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
}

// 2. click 带真实坐标：el.click() 给的是 (0,0)，页面按 clientX 判位置会判成点在左上角
{
  const { d, created, acts } = setup("<button id='b'>提交</button>");
  created.renumber();
  let got = null;
  d.getElementById("b").addEventListener("click", (e) => { got = [e.clientX, e.clientY]; });
  await acts.click({ idx: 1 });
  eq("click 坐标是元素中心", got, [140, 60]);
}

// 3. 落点被遮挡：回执说点了、页面没反应，是最难查的错，所以在点之前就拒绝
{
  const { d, created, acts } = setup("<button id='b'>提交</button>");
  created.renumber();
  const cover = d.createElement("div");
  cover.textContent = "登录浮层";
  d.body.appendChild(cover);
  cover.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0 });
  d.elementFromPoint = () => cover;
  let threw = null;
  try { await acts.click({ idx: 1 }); } catch (e) { threw = e; }
  ok("被遮挡时拒绝点击", !!threw, "没有抛错，等于点在了浮层上却报成功");
  ok("错误里点名遮挡物", !!threw && /登录浮层/.test(threw.message || threw.error && threw.error.message || ""), threw && JSON.stringify(threw.message || ""));
}

// 4. 影子树里的元素：elementFromPoint 返回宿主，不能误判成遮挡
{
  const { dom, d, created, acts } = setup("<div id='host'></div>");
  const host = d.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  const btn = d.createElement("button");
  btn.textContent = "影子按钮";
  btn.getBoundingClientRect = () => ({ left: 10, top: 10, width: 60, height: 20, right: 70, bottom: 30, x: 10, y: 10 });
  btn.scrollIntoView = () => {};
  root.appendChild(btn);
  created.renumber();
  d.elementFromPoint = () => host;
  let threw = null;
  try { await acts.click({ by_text: "影子按钮" }); } catch (e) { threw = e; }
  ok("影子树宿主命中不误判遮挡", !threw, threw && String(threw.message || ""));
}

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);
