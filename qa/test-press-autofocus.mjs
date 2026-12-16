// 回归：焦点在页面空白时按 Enter，页面只有一个可编辑框（input/textarea/contenteditable）
// 应自动聚焦它再派发按键；多个框不猜；复选框/禁用框不算可编辑框。
// 运行：node qa/test-press-autofocus.mjs
import { JSDOM } from "jsdom";
import { createPress } from "../src/services/browser.page/impl/actions-press.js";

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}${detail ? "\n    " + detail : ""}`);
};

async function run(html, key = "Enter") {
  const dom = new JSDOM(`<body>${html}</body>`, { url: "https://example.com/" });
  const w = dom.window;
  const d = w.document;
  let keys = 0;
  for (const el of d.querySelectorAll("input,textarea,[contenteditable]")) {
    el.addEventListener("keydown", () => { keys += 1; });
  }
  const press = createPress({ d, w, withDiff: async (_label, fn) => { await fn(); return "按了"; } });
  const out = await press({ key });
  return { w, d, out, keys };
}

// 1. 只有一个 input：自动聚焦并派发按键
{
  const { d, out, keys } = await run(`<input type="text" value="hi">`);
  ok("单个 input 被自动聚焦", d.activeElement === d.querySelector("input"), String(d.activeElement && d.activeElement.tagName));
  ok("单个 input 收到 keydown", keys === 1, String(keys));
  ok("回执说明已先聚焦", /已先聚焦/.test(out), out);
}

// 2. 只有一个 textarea：同样自动聚焦
{
  const { d, out, keys } = await run(`<textarea>hello</textarea>`);
  ok("单个 textarea 被自动聚焦", d.activeElement === d.querySelector("textarea"), String(d.activeElement && d.activeElement.tagName));
  ok("单个 textarea 收到 keydown", keys === 1, String(keys));
  ok("多行提示仍在", /天生多行/.test(out), out);
}

// 3. 单个 contenteditable 保持原行为
{
  const { d, out, keys } = await run(`<div contenteditable="true">写点</div>`);
  ok("contenteditable 仍自动聚焦", d.activeElement === d.querySelector("[contenteditable]"), String(d.activeElement && d.activeElement.tagName));
  ok("contenteditable 收到 keydown", keys === 1, String(keys));
}

// 4. 两个 input：不猜，不聚焦
{
  const { d, out } = await run(`<input type="text" value="a"><input type="text" value="b">`);
  ok("两个 input 不自动聚焦", d.activeElement === d.body, String(d.activeElement && d.activeElement.tagName));
  ok("提示焦点不在框上", /焦点不在框上/.test(out), out);
}

// 5. 只有一个复选框：不是可编辑框，不聚焦
{
  const { d, out } = await run(`<input type="checkbox">`);
  ok("复选框不算可编辑框", d.activeElement === d.body, String(d.activeElement && d.activeElement.tagName));
  ok("复选框页提示焦点不在框上", /焦点不在框上/.test(out), out);
}

// 6. 只有一个禁用 input：不把自己的焦点塞给不能写的框
{
  const { d, out } = await run(`<input type="text" value="x" disabled>`);
  ok("禁用 input 不自动聚焦", d.activeElement === d.body, String(d.activeElement && d.activeElement.tagName));
  ok("禁用页提示焦点不在框上", /焦点不在框上/.test(out), out);
}

console.log(`\n${pass} 过 ${fail} 不过`);
process.exit(fail ? 1 : 0);
