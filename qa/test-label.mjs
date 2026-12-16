// labelOf 的 accname 回归：八个用例，覆盖 2B 到 2F 与两处有意偏离。
// 运行：node qa/test-label.mjs
import { JSDOM } from "jsdom";
import { labelOf } from "../src/services/browser.page/impl/read.js";

const cases = [
  ["aria-labelledby 跨元素取名", `<span id="l1">搜索</span><button aria-labelledby="l1">X</button>`, "搜索"],
  ["aria-label 必须压过可见文字", `<button aria-label="关闭">×</button>`, "关闭"],
  ["label[for] 给输入框取名", `<label for="q">邮箱</label><input id="q">`, "邮箱"],
  ["img 用 alt 取名", `<img alt="公司标志" src="x.png">`, "公司标志"],
  ["纯文字按钮", `<button>提交</button>`, "提交"],
  ["包裹式 label", `<label>同意条款<input type="checkbox"></label>`, "同意条款"],
  ["placeholder 兜底（偏离规范）", `<input placeholder="搜索词">`, "搜索词"],
  ["密码框不回退 value", `<input type="password" value="hunter2">`, "密码框"],
];

let pass = 0;
let fail = 0;

for (const [name, html, want] of cases) {
  const dom = new JSDOM(`<body>${html}</body>`);
  const el = dom.window.document.body.querySelector("button, input, img");
  let got = "";
  try {
    got = labelOf(el, new WeakMap());
  } catch (e) {
    got = "抛错：" + e.message;
  }
  const ok = got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? "✓" : "✗"} ${name}\n    期望 ${JSON.stringify(want)}  实得 ${JSON.stringify(got)}`);
}

// 边界：引用自己不能死循环
{
  const dom = new JSDOM(`<body><button id="self" aria-labelledby="self">回环</button></body>`);
  const el = dom.window.document.querySelector("#self");
  let got = "";
  try {
    got = labelOf(el, new WeakMap());
  } catch (e) {
    got = "抛错：" + e.message;
  }
  const ok = got === "回环";
  ok ? pass++ : fail++;
  console.log(`${ok ? "✓" : "✗"} aria-labelledby 引用自己不递归\n    期望 "回环"  实得 ${JSON.stringify(got)}`);
}

console.log(`\n${pass} 过 ${fail} 不过`);

// ── 旧实现对照：证明这次改动不是白改 ──────────────────────────
// 照抄 27.2.6 的 labelOf 逻辑（只保留会影响结果的部分）。
const oldVisibleText = (el) => String(el.textContent || "").replace(/\s+/g, " ").trim();
function oldLabelOf(el) {
  if (!el) return "";
  const own = String(
    el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.getAttribute("data-placeholder") || el.getAttribute("title") || el.name || "",
  );
  const text = oldVisibleText(el) || own.replace(/\s+/g, " ").trim();
  if (String(el.type || "").toLowerCase() === "password" && !text) return "密码框";
  return text.slice(0, 60);
}

let oldPass = 0;
let oldFail = 0;
const shown = [];
for (const [name, html, want] of cases) {
  const dom = new JSDOM(`<body>${html}</body>`);
  const el = dom.window.document.body.querySelector("button, input, img");
  const got = oldLabelOf(el);
  if (got === want) oldPass++;
  else {
    oldFail++;
    shown.push(`    ${name}：期望 ${JSON.stringify(want)}，旧代码给 ${JSON.stringify(got)}`);
  }
}
console.log(`\n旧实现（27.2.6）：${oldPass} 过 ${oldFail} 不过`);
for (const line of shown) console.log(line);

process.exit(fail ? 1 : 0);