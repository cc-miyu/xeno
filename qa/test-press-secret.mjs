import { createPress } from "../src/services/browser.page/impl/actions-press.js";

// 回归：press 的回执（框里还有 / 已发出去了）也不能把敏感框的值抄进回执。
// 判据统一走 read.js 的 isSecretField。

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};
class FakeKey { constructor(type, init) { this.type = type; Object.assign(this, init); } }
const mkEl = (o) => {
  const attrs = Object.assign({}, o.attrs || {});
  return {
    tagName: o.tagName || "INPUT", type: o.type || "text", value: o.value || "", textContent: "",
    isContentEditable: false, name: o.name || "", disabled: false,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    dispatchEvent() { if (o.onKey) o.onKey(this); return true; },
    focus() {}, scrollIntoView() {}, closest: () => null,
  };
};
const runPress = async (el, key = "Enter") => {
  const w = { location: { href: "https://e.test/" }, KeyboardEvent: FakeKey };
  const d = { activeElement: el, body: {}, querySelectorAll: () => [] };
  const press = createPress({ d, w, withDiff: async (_label, fn) => { await fn(); return "按了"; } });
  return press({ key });
};

// 1. 密码框按回车、值没清（没发出去）：回执不能带出密码
{
  const p = mkEl({ type: "password", name: "pwd", value: "s3cret!" });
  const out = await runPress(p);
  ok("密码框未清空有提示", out.includes("框里还有"), out);
  ok("密码框未清空回执不含明文", !out.includes("s3cret"), out);
}

// 2. 密码框按回车、站点清空并提交：回执不能带出旧密码
{
  const p = mkEl({ type: "password", name: "pwd", value: "s3cret!", onKey: (el) => { el.value = ""; } });
  const out = await runPress(p);
  ok("密码框发出有回执", out.includes("发出去了"), out);
  ok("密码框发出回执不含明文", !out.includes("s3cret"), out);
}

// 3. 普通输入框照旧报出内容
{
  const t = mkEl({ type: "text", name: "city", value: "上海" });
  const out = await runPress(t);
  ok("普通框回执保留内容", out.includes("上海"), out);
}

// 4. 按名字识别的敏感框（api_key）同样不回读
{
  const k = mkEl({ type: "text", name: "api_key", value: "sk-live-123" });
  const out = await runPress(k);
  ok("敏感名字框按回车不回读", !out.includes("sk-live-123"), out);
}

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
