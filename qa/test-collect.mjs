import { JSDOM } from "jsdom";
import { createIndex } from "../src/services/browser.page/impl/dom-index.js";

let bad = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { bad += 1; console.log("✗ " + name + "\n  得到 " + JSON.stringify(got) + "\n  期望 " + JSON.stringify(want)); }
  else console.log("✓ " + name);
};

// jsdom 不做布局：give box 让 isShown 的尺寸判断能过。
function box(dom, sel) {
  for (const el of dom.window.document.querySelectorAll(sel)) {
    el.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 });
  }
}

// 场景 1：前面 700 个隐藏按钮，后面 5 个可见。
// 旧实现原始池上限是 max(240, 160*4)=640，前 640 个全被隐藏元素占满，
// 过滤后一个可见都拿不到，而且 raw 已满不会下钻 —— 结果是"这一页没有可点的东西"。
// 这正是用户真机撞到的那种"明明在页面上却说没有"。
{
  const dom = new JSDOM("<body></body>");
  const d = dom.window.document;
  for (let i = 0; i < 700; i += 1) {
    const b = d.createElement("button");
    b.textContent = "藏" + i;
    b.style.display = "none";
    d.body.appendChild(b);
  }
  for (let i = 0; i < 5; i += 1) {
    const b = d.createElement("button");
    b.textContent = "可见" + i;
    d.body.appendChild(b);
  }
  box(dom, "button[style], button:not([style])");
  const idx = createIndex({ w: dom.window, d });
  const got = idx.collect(new WeakMap()).map((el) => el.textContent);
  eq("700 隐藏 + 5 可见 → 5 个都在", got, ["可见0", "可见1", "可见2", "可见3", "可见4"]);
}

// 场景 2：可见元素超过上限时按 cap 截断，且截断的是尾部不是头部
{
  const dom = new JSDOM("<body></body>");
  const d = dom.window.document;
  for (let i = 0; i < 200; i += 1) {
    const b = d.createElement("button");
    b.textContent = "b" + i;
    d.body.appendChild(b);
  }
  box(dom, "button");
  const idx = createIndex({ w: dom.window, d });
  const all = idx.collect(new WeakMap());
  eq("200 可见 → cap 160", all.length, 160);
  eq("保留头部", all[0].textContent, "b0");
  eq("截掉尾部", all[159].textContent, "b159");
  eq("cap=5 生效", idx.collect(new WeakMap(), 5).length, 5);
  eq("cap=0 不扫", idx.collect(new WeakMap(), 0).length, 0);
}

// 场景 3：主文档不够时下钻影子树，顺序仍在主文档之后
{
  const dom = new JSDOM("<body><div id='host'></div><button>外面的</button></body>");
  const d = dom.window.document;
  const host = d.getElementById("host");
  const root = host.attachShadow({ mode: "open" });
  const inner = d.createElement("button");
  inner.textContent = "影子里的";
  root.appendChild(inner);
  box(dom, "button");
  inner.getBoundingClientRect = () => ({ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 });
  const idx = createIndex({ w: dom.window, d });
  const got = idx.collect(new WeakMap()).map((el) => el.textContent);
  eq("影子树被下钻且排在主文档之后", got, ["外面的", "影子里的"]);
}

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);
