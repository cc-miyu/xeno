import { createType } from "../src/services/browser.page/impl/actions-write.js";

// 回归：type 动作的标签与“输入框现在是…”回执也不能抄出敏感框的值/输入内容。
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
    isContentEditable: false, name: o.name || "", disabled: false, id: o.id || "",
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    scrollIntoView() {}, focus() {}, closest: () => null, dispatchEvent() { return true; },
  };
};
const runType = async (el, text, extra = {}) => {
  const dom = {
    d: {}, w: { KeyboardEvent: FakeKey },
    targetOf: () => el, setValue: (e, v) => { e.value = v; }, pickOption: () => "",
  };
  const type = createType(dom, async (label, fn) => { await fn(); return label; });
  return type(Object.assign({ idx: 1, text }, extra));
};

// 1. 按名字识别的敏感框（api_key，text 类型）：标签与回执都不回读
{
  const k = mkEl({ type: "text", name: "api_key" });
  const out = await runType(k, "sk-live-123");
  ok("敏感名字框输入值不进回执", !out.includes("sk-live-123"), out);
}
// 2. 密码框（type=password）同样不回读
{
  const p = mkEl({ type: "password", name: "pwd" });
  const out = await runType(p, "s3cret!");
  ok("密码框输入值不进回执", !out.includes("s3cret"), out);
  ok("密码框掩码标签在", out.includes("••••••"), out);
}
// 3. 普通输入框照常回显（行为不回归）
{
  const t = mkEl({ type: "text", name: "city" });
  const out = await runType(t, "上海");
  ok("普通框照常回显", out.includes("上海"), out);
}
// 4. 敏感框提交后清空：submitSaid 也不能带出原文
{
  const k = mkEl({ type: "text", name: "token", value: "" });
  const dom = {
    d: {}, w: { KeyboardEvent: FakeKey },
    targetOf: () => k, setValue: (e, v) => { e.value = v; }, pickOption: () => "",
  };
  // 模拟提交后站点清空输入框
  const type = createType(dom, async (label, fn) => { await fn(); k.value = ""; return label; });
  const out = await type({ idx: 1, text: "tok-abc", submit: true });
  ok("敏感框提交清空后不回读原文", !out.includes("tok-abc"), out);
}

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
