import { makeFieldWatch } from "../src/services/browser.page/impl/field-watch.js";

// 回归：敏感框的“变没变”不能只比长度（同长度换密码会被当成没变），也不能把明文写进快照。
let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};
const el = (v) => {
  const attrs = { placeholder: "密码" };
  return { tagName: "INPUT", type: "password", value: v, textContent: "", isContentEditable: false, name: "pwd",
    getAttribute: (k) => (k in attrs ? attrs[k] : null) };
};
const p = el("aaaa");
const w = makeFieldWatch({ querySelectorAll: () => [p] });
const before = w.snapshot();
ok("快照里不存明文", !Array.from(before.values()).join("|").includes("aaaa"), String(Array.from(before.values())));

// 1. 同长度换值也要报变化
p.value = "bbbb";
const rows = w.diff(before, [], 12);
ok("同长度换密有新回执", rows.length === 1, JSON.stringify(rows));
ok("回执不回读新明文", !rows.join("").includes("bbbb"), rows.join("|"));
ok("回执带“已修改”语义", /已修改/.test(rows.join("")), rows.join("|"));

// 2. 同值仍不出回执（不能变成每次都报）
const same = w.snapshot();
const rows2 = w.diff(same, [], 12);
ok("值相同不出回执", rows2.length === 0, JSON.stringify(rows2));

// 3. 普通框比较不回归
const t = { tagName: "INPUT", type: "text", value: "北京", textContent: "", isContentEditable: false, name: "city",
  getAttribute: () => null };
const w2 = makeFieldWatch({ querySelectorAll: () => [t] });
const b2 = w2.snapshot();
t.value = "上海";
const r2 = w2.diff(b2, [], 12);
ok("普通框仍报新值", r2.join("").includes("上海"), r2.join("|"));

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
