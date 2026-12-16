// 回归：copy 动作把输入框的值写进系统剪贴板，必须按 isSecretField 拦截
// （api_key/token 等 text 框与敏感 textarea 同样不能复制），普通框照常复制。
// 运行：node qa/test-copy-secret.mjs
import { JSDOM } from "jsdom";
import { installPageAgent } from "../src/services/browser.page/impl/content.js";

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}${detail ? "\n    " + detail : ""}`);
};

function setup(html, sel) {
  const dom = new JSDOM(`<body>${html}</body>`, { url: "https://example.com/" });
  const w = dom.window;
  const d = w.document;
  let copied = null;
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: async (t) => { copied = t; } },
    configurable: true,
  });
  const browser = { runtime: { onMessage: { addListener() {} }, sendMessage: async () => ({ ok: true }) } };
  const agent = installPageAgent({ window: w, document: d, browser });
  for (const el of d.querySelectorAll(sel)) {
    el.getBoundingClientRect = () => ({ width: 100, height: 20, left: 0, top: 0, right: 100, bottom: 20 });
    el.checkVisibility = () => true;
  }
  return { agent, getCopied: () => copied };
}

// 1. api_key 文本框：拒复制，剪贴板未写
{
  const { agent, getCopied } = setup(`<input type="text" name="api_key" value="sk-live-123">`, "input");
  const got = await agent.handle("act", { action: "copy", selector: "input" });
  ok("api_key 框拒绝复制", got.ok === false && got.error && got.error.code === "E_TOOL_FAIL", JSON.stringify(got));
  ok("api_key 值没进剪贴板", getCopied() === null, JSON.stringify(getCopied()));
  ok("报错说明敏感字段", got.ok === false && /敏感/.test(got.error.message), JSON.stringify(got));
}

// 2. password 框仍拒绝
{
  const { agent, getCopied } = setup(`<input type="password" value="hunter2">`, "input");
  const got = await agent.handle("act", { action: "copy", selector: "input" });
  ok("密码框仍拒绝复制", got.ok === false && getCopied() === null, JSON.stringify(got));
}

// 3. 敏感 textarea（access_token）同样拒绝
{
  const { agent, getCopied } = setup(`<textarea name="access_token">tok-xyz</textarea>`, "textarea");
  const got = await agent.handle("act", { action: "copy", selector: "textarea" });
  ok("敏感 textarea 拒绝复制", got.ok === false && getCopied() === null, JSON.stringify(got));
}

// 4. 普通文本框照常复制
{
  const { agent, getCopied } = setup(`<input type="text" name="q" value="hello">`, "input");
  const got = await agent.handle("act", { action: "copy", selector: "input" });
  ok("普通文本框可以复制", got.ok === true && getCopied() === "hello", JSON.stringify(got) + " copied=" + JSON.stringify(getCopied()));
}

console.log(`\n${pass} 过 ${fail} 不过`);
process.exit(fail ? 1 : 0);
