// 回归：敏感输入框（api_key/token 等非 password 类型）与 textarea 的值不能被当成可访问名读出来；
// 普通输入框里“已经输入的文字”也不是它的名字；提交按钮的 value 仍是名字。
// 运行：node qa/test-label-secret.mjs
import { JSDOM } from "jsdom";
import { labelOf } from "../src/services/browser.page/impl/read.js";

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}${detail ? "\n    " + detail : ""}`);
};
const lbl = (html, sel = "input, textarea") => {
  const dom = new JSDOM(`<body>${html}</body>`);
  return labelOf(dom.window.document.body.querySelector(sel), new WeakMap());
};

// 1. 非 password 的敏感文本输入框：值是凭据，绝不能被当成名字
const a = lbl(`<input type="text" name="api_key" value="sk-live-123">`);
ok("api_key 文本框不回读 value", !a.includes("sk-live-123"), JSON.stringify(a));
ok("api_key 文本框给敏感标识", a === "敏感输入框", JSON.stringify(a));

// 2. id 命中敏感词同样处理
const b = lbl(`<input type="text" id="access_token" value="tok-abc">`);
ok("access_token 文本框不回读 value", !b.includes("tok-abc"), JSON.stringify(b));

// 3. 敏感 textarea：内容就是值
const c = lbl(`<textarea name="api_key">sk-textarea</textarea>`, "textarea");
ok("敏感 textarea 不回读内容", !c.includes("sk-textarea"), JSON.stringify(c));

// 4. 普通输入框：已经输入的文字不是元素名字
const d = lbl(`<input type="text" name="q" value="hello">`);
ok("普通文本框不把已输入文字当名字", d !== "hello", JSON.stringify(d));

// 5. 密码框保持原标签
const e = lbl(`<input type="password" value="hunter2">`);
ok("密码框仍叫密码框", e === "密码框", JSON.stringify(e));

// 6. 显式标签/占位符优先于敏感兜底
const f = lbl(`<input type="text" name="api_key" aria-label="API Key" value="sk-live-123">`);
ok("aria-label 仍生效且不带出值", f === "API Key", JSON.stringify(f));
const g = lbl(`<input type="text" name="api_key" placeholder="输入密钥">`);
ok("placeholder 仍生效", g === "输入密钥", JSON.stringify(g));

// 7. 按钮类 input 的 value 仍按规范作名字
const h = lbl(`<input type="submit" value="提交">`);
ok("submit 按钮 value 仍是名字", h === "提交", JSON.stringify(h));
const i = lbl(`<input type="button" value="Go">`);
ok("button 按钮 value 仍是名字", i === "Go", JSON.stringify(i));

console.log(`\n${pass} 过 ${fail} 不过`);
process.exit(fail ? 1 : 0);
