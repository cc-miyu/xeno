import { JSDOM } from "jsdom";
import { createDom } from "../src/services/browser.page/impl/dom.js";

let bad = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { bad += 1; console.log("✗ " + name + "\n  得到 " + JSON.stringify(got) + "\n  期望 " + JSON.stringify(want)); }
  else console.log("✓ " + name);
};
const ok = (name, cond, extra) => { if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); } else console.log("✓ " + name); };

const R = { left: 10, top: 10, width: 80, height: 20, right: 90, bottom: 30, x: 10, y: 10 };
const setup = (html) => {
  const dom = new JSDOM("<body>" + html + "</body>");
  const d = dom.window.document;
  for (const el of d.querySelectorAll("*")) {
    el.getBoundingClientRect = () => R;
    el.scrollIntoView = () => {};
  }
  // 动态插进来的节点也要有盒子，否则 jsdom 里它们"不可见"，测不到指纹。
  const mockAll = () => {
    for (const el of d.querySelectorAll("*")) {
      el.getBoundingClientRect = () => R;
      el.scrollIntoView = () => {};
    }
  };
  const c = createDom({ w: dom.window, d });
  c.renumber();
  return { w: dom.window, d, c, mockAll };
};

// 1. 页面重渲染：旧节点被替换，指纹唯一 → 认回新节点，不要求重新 read
{
  const { d, c, mockAll } = setup("<div id='box'><button>提交</button></div>");
  const idx = c.BY_ID;
  const oldBtn = d.querySelector("button");
  const id = c.BY_EL.get(oldBtn);
  ok("拿到编号", typeof id === "number", String(id));
  // 模拟框架重渲染：整块换掉，但新按钮还是同一个东西
  d.getElementById("box").innerHTML = "<button>提交</button>";
  mockAll();
  const newBtn = d.querySelector("button");
  ok("旧节点真的断了", !oldBtn.isConnected, "旧节点还连着，这个测试没测到东西");
  const got = c.find({ idx: id });
  ok("按指纹认回新节点", got === newBtn, "认回来的是别的元素");
  eq("重绑后编号指向新节点", c.BY_EL.get(newBtn), id);
}

// 2. 指纹撞车（两个一模一样的按钮）→ 明确拒绝，不猜第几个
{
  const { d, c, mockAll } = setup("<div id='box'><button>确定</button></div>");
  const oldBtn = d.querySelector("button");
  const id = c.BY_EL.get(oldBtn);
  d.getElementById("box").innerHTML = "<button>确定</button><button>确定</button>";
  mockAll();
  let threw = null;
  try { c.find({ idx: id }); } catch (e) { threw = e; }
  ok("指纹撞车时拒绝", !!threw);
  ok("错误里说清有几个", !!threw && /2 个/.test(String(threw.message || "")), threw && String(threw.message || ""));
}

// 3. 元素彻底消失 → 报"换了"，不是"不存在"
{
  const { d, c, mockAll } = setup("<div id='box'><button>只此一个</button></div>");
  const id = c.BY_EL.get(d.querySelector("button"));
  d.getElementById("box").innerHTML = "";
  mockAll();
  let threw = null;
  try { c.find({ idx: id }); } catch (e) { threw = e; }
  ok("元素消失时报换了", !!threw && /换掉了/.test(String(threw.message || "")), threw && String(threw.message || ""));
}

// 4. 元素还在图上但被隐藏 → 仍然是"隐藏了"，不走指纹
{
  const { d, c } = setup("<button id='b'>按钮</button>");
  const id = c.BY_EL.get(d.getElementById("b"));
  d.getElementById("b").style.display = "none";
  let threw = null;
  try { c.find({ idx: id }); } catch (e) { threw = e; }
  ok("隐藏时报隐藏", !!threw && /隐藏/.test(String(threw.message || "")), threw && String(threw.message || ""));
}

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);
