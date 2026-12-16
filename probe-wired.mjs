// 接线后的端到端：所有输入都过产品自己的 normalizeCall，再落到真实页面执行
import pkg from "/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.js";
import fs from "node:fs";
import { normalizeCall } from "./src/lib/tools/registry.js";

const { chromium } = pkg;
const LT = "\u003c", GT = "\u003e";
const J = (n, a) => JSON.stringify({ name: n, arguments: a });

// 1) 解析层：方言与命令行两条入口都不能乱
const parseCases = [
  ["JSON", J("click", { index: 12 })],
  ["Qwen XML", LT + "function=type" + GT + LT + "parameter=index" + GT + "3" + LT + "/parameter" + GT + LT + "parameter=text" + GT + "你好" + LT + "/parameter" + GT + LT + "/function" + GT],
  ["act by_text", J("act", { action: "click", by_text: "登录" })],
  ["命令行 click", "click 12"],
  ["命令行 read 带参", "read --compact --max-chars 1200"],
  ["命令行 tab", "tab switch 4"],
  ["未知方言", J("do_something", { foo: 1 })],
  ["自然语言", "帮我点一下登录"],
  ["空", ""],
];
let pOk = 0;
for (const [k, v] of parseCases) {
  const r = normalizeCall("miyu", { cmd: v });
  const ok = !!r.name || !!r.error;
  pOk += ok ? 1 : 0;
  console.log("  " + (ok ? "OK  " : "RED") + " " + k.padEnd(16) + " → " + (r.name || ("err: " + String(r.error).slice(0, 40))) + (r.args ? " " + JSON.stringify(r.args) : ""));
}
console.log("解析入口", pOk + "/" + parseCases.length);

// 2) 执行层：走 normalizeCall 的输出，在复杂页上真做
const page = await (await chromium.launch({ executablePath: "/opt/vm/preinstall/ms-playwright/chromium-1169/chrome-linux/chrome" })).newPage();
await page.setContent(fs.readFileSync("/home/user/work/uidraft/v5/mess.html", "utf8"));
await page.addScriptTag({ path: "/home/user/work/uidraft/proto-v2b.js" });
await page.evaluate(() => {
  window.__run = function (action, args) {
    const label = (e) => [e.textContent, e.value, e.getAttribute("aria-label"), e.getAttribute("placeholder"), e.getAttribute("name")].filter((x) => x != null).join(" / ");
    const list = window.__v2b.all();
    let el = null, why = "";
    if (args.idx != null) { el = list[Number(args.idx) - 1]; why = "idx"; }
    else if (args.by_text) {
      const hits = list.filter((e) => label(e).includes(args.by_text));
      if (hits.length === 1) { el = hits[0]; why = "text"; }
      else return { refused: hits.length + " 个候选" };
    } else if (args.selector) { el = document.querySelector(args.selector); why = "selector"; }
    if (!el && !["click_at", "hover_at", "scroll", "press"].includes(action)) return { refused: "没定位" };
    const ev = (t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true }));
    switch (action) {
      case "click": el.click(); break;
      case "dblclick": ev("dblclick"); break;
      case "rightclick": ev("contextmenu"); break;
      case "hover": ev("mouseover"); break;
      case "check": el.checked = true; el.dispatchEvent(new Event("change", { bubbles: true })); break;
      case "select": el.value = String(args.value); el.dispatchEvent(new Event("change", { bubbles: true })); break;
      case "type": window.__v2b.fill(el, String(args.text)); if (args.submit) el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); break;
      case "press": (el || document.activeElement).dispatchEvent(new KeyboardEvent("keydown", { key: String(args.key), bubbles: true })); break;
      case "submit": (el.form || el.closest("form")).requestSubmit(); break;
      case "scroll_into_view": el.scrollIntoView({ block: "center" }); break;
      case "click_at": { const t = document.elementFromPoint(args.x, args.y); if (t) t.click(); return { hit: t && t.id }; }
      case "scroll": window.scrollBy(0, String(args.direction) === "up" ? -(window.innerHeight) : window.innerHeight); break;
      default: return { refused: "执行器没有 " + action };
    }
    return { how: why, tag: el && el.localName + "#" + (el.id || "") };
  };
});

const execCases = [
  ["深埋", J("click", { by_text: "深埋按钮" }), "deepBtn"],
  ["影子", J("click", { by_text: "影子按钮" }), "shadowBtn"],
  ["iframe", J("click", { by_text: "iframe 里的按钮" }), "iframe-clicked"],
  ["同名拒绝", J("click", { by_text: "保存" }), "refused"],
  ["输入回车", J("type", { index: 6, text: "明白，已完成", submit: true }), "enter-in-ed"],
  ["勾选", J("check", { by_text: "同意" }), "state"],
  ["提交", J("submit", { by_text: "提交" }), "submitted"],
  ["滚动", J("scroll", { direction: "down" }), "scrolled"],
];
let eOk = 0;
for (const [k, txt, want] of execCases) {
  await page.evaluate(() => { window.__log.length = 0; });
  const r = normalizeCall("miyu", { cmd: txt });
  if (!r.name) { console.log("  RED " + k + " 解析失败 " + r.error); continue; }
  const action = r.args.action || r.name.replace(/^browser_/, "");
  const out = await page.evaluate(([a, b]) => window.__run(a, b), [action, r.args]);
  await page.waitForTimeout(70);
  const log = await page.evaluate(() => window.__log.map((x) => x[0]));
  let ok;
  if (want === "refused") ok = !!out.refused;
  else if (want === "state") ok = await page.evaluate(() => document.getElementById("cb").checked === true);
  else ok = log.includes(want);
  eOk += ok ? 1 : 0;
  console.log("  " + (ok ? "OK  " : "RED") + " " + k.padEnd(10) + " " + JSON.stringify(r.args) + " → " + JSON.stringify(out) + " log=" + JSON.stringify(log));
}
console.log("执行链路", eOk + "/" + execCases.length);
await page.context().browser().close();
