import { JSDOM } from "jsdom";
import { createDom } from "../src/services/browser.page/impl/dom.js";

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};

const R = { left: 10, top: 10, width: 80, height: 20, right: 90, bottom: 30, x: 10, y: 10 };
const cards = (page, n) => Array.from({ length: n }, (_, i) =>
  `<div class="c"><a href="https://e.test/v/${page}/${i}" target="_blank">结果 ${page}-${i}</a><button>收藏 ${page}-${i}</button></div>`).join("");

const setup = (html, url) => {
  const dom = new JSDOM("<body>" + html + "</body>", { url });
  const w = dom.window;
  const d = w.document;
  const box = () => {
    for (const el of d.querySelectorAll("*")) {
      el.getBoundingClientRect = () => R;
      el.scrollIntoView = () => {};
    }
  };
  box();
  // jsdom 依赖元素“有盒子”才有可见性；页面换块后新节点也要补一次。
  const page = { w, d, dom, box };
  return page;
};

// 1. 指纹表不能比编号表多：反复 read 同一页不累积
{
  const p = setup(cards(0, 40), "https://e.test/search?q=a");
  const c = createDom({ w: p.w, d: p.d });
  for (let round = 0; round < 5; round += 1) c.renumber();
  ok("同一页反复 renumber：指纹数量 == 编号数量", c.index.FP.size === c.index.BY_ID.size,
    "FP " + c.index.FP.size + " / BY_ID " + c.index.BY_ID.size);
}

// 2. 整块换页（旧节点全断）后，指纹跟着编号一起清掉，不留上一页的键
{
  const p = setup(cards(0, 40), "https://e.test/search?q=a");
  const c = createDom({ w: p.w, d: p.d });
  c.renumber();
  const first = c.index.BY_ID.size;
  p.d.getElementById("app") || p.d.body.insertAdjacentHTML("afterbegin", "<div id='app'></div>");
  for (let i = 0; i < 6; i += 1) {
    p.d.body.insertAdjacentHTML("beforeend", "<div class='row'>" + cards(i + 1, 40) + "</div>");
    p.d.querySelectorAll(".c").forEach((n) => n.remove());
    p.box();
    c.renumber();
  }
  ok("换 6 次块后编号表不膨胀", c.index.BY_ID.size <= first + 2, "BY_ID " + c.index.BY_ID.size + " 首轮 " + first);
  ok("换 6 次块后指纹表不膨胀", c.index.FP.size === c.index.BY_ID.size, "FP " + c.index.FP.size + " / BY_ID " + c.index.BY_ID.size);
}

// 3. SPA 换搜索词（改 query 不销毁文档）：旧编号作废，且新编号不复用旧号
{
  const p = setup(cards(0, 20), "https://e.test/search?q=a");
  const c = createDom({ w: p.w, d: p.d });
  c.renumber();
  const oldIds = [...c.index.BY_ID.keys()];
  const maxOld = Math.max(...oldIds);
  p.w.history.pushState({}, "", "/search?q=b");
  p.d.body.innerHTML = cards(1, 20);
  p.box();
  c.renumber();
  const newIds = [...c.index.BY_ID.keys()];
  ok("换址后旧编号全部作废", oldIds.every((id) => !c.index.BY_ID.has(id)), "旧号仍在表里");
  ok("换址后新编号从更大的号段开始（不复用）", newIds.every((id) => id > maxOld),
    "最大旧号 " + maxOld + "，最小新号 " + Math.min(...newIds));
  ok("换址后指纹表与编号表一致", c.index.FP.size === c.index.BY_ID.size, "FP " + c.index.FP.size + " / BY_ID " + c.index.BY_ID.size);
}

// 4. 只改 hash 不清表：前端常拿 hash 记状态，不该让它把整页编号冲掉
{
  const p = setup(cards(0, 12), "https://e.test/search?q=a");
  const c = createDom({ w: p.w, d: p.d });
  c.renumber();
  const before = [...c.index.BY_ID.keys()];
  p.w.location.hash = "#page2";
  c.renumber();
  ok("只改 hash 时编号保持", before.every((id) => c.index.BY_ID.has(id)), "编号被清了");
}

// 5. 换址后旧编号定位必须失败，而不是认到新页的元素
{
  const p = setup("<button>旧按钮</button>", "https://e.test/a?x=1");
  const c = createDom({ w: p.w, d: p.d });
  c.renumber();
  const id = c.index.BY_EL.get(p.d.querySelector("button"));
  p.w.history.pushState({}, "", "/b?x=2");
  p.d.body.innerHTML = "<button>另一个按钮</button>";
  p.box();
  c.renumber();
  let threw = null;
  try { c.find({ idx: id }); } catch (e) { threw = e; }
  ok("换址后旧编号必须失效并提示重新 read", !!threw && /变了|换掉|隐藏|不在这次的回执里/.test(String(threw.message || "")), threw && String(threw.message));
}

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
