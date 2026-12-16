import { makeFieldWatch } from "../src/services/browser.page/impl/field-watch.js";

// 回归：敏感输入框的变化只能报“变没变”，不能把框里的值写进回执。
// 回执会进聊天记录、也会进模型上下文；判据用 read.js 的 isSecretField（唯一来源）。

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};
const el = (o) => {
  const attrs = Object.assign({}, o.attrs || {});
  return {
    tagName: o.tagName || "INPUT", type: o.type || "text", value: o.value || "",
    textContent: o.textContent || "", isContentEditable: !!o.ce, name: o.name || "",
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
  };
};
const watch = (list) => makeFieldWatch({ querySelectorAll: () => list });
const rowsAfter = (w, el0, next, cap = 12) => {
  const before = w.snapshot();
  el0.value = next;
  return w.diff(before, [], cap);
};

// 1. 密码框：变化要报，但原文不能出现在回执里
{
  const p = el({ type: "password", name: "pwd", attrs: { placeholder: "密码" }, value: "old" });
  const w = watch([p]);
  const rows = rowsAfter(w, p, "s3cret!");
  ok("密码框变化有回执", rows.length === 1, JSON.stringify(rows));
  ok("密码框回执不含明文", !rows.join("").includes("s3cret"), rows.join("|"));
  ok("密码框回执不含旧值", !rows.join("").includes("old"), rows.join("|"));
  ok("密码框回执说明不回读", /已修改|已改/.test(rows.join("")), rows.join("|"));
}

// 2. 按名字/自动填充认出的敏感框（text 类型）也不能回读
{
  const k = el({ type: "text", name: "api_key", value: "sk-a" });
  const w = watch([k]);
  const rows = rowsAfter(w, k, "sk-b");
  ok("敏感名字框不回读", !rows.join("").includes("sk-b"), rows.join("|"));
}

// 3. 普通输入框照常报出新值
{
  const c = el({ type: "text", name: "city", value: "北京" });
  const w = watch([c]);
  const rows = rowsAfter(w, c, "上海");
  ok("普通框仍报变化值", rows.join("").includes("上海"), rows.join("|"));
}

// 4. 清空敏感框：只说清空
{
  const p = el({ type: "password", name: "pwd", value: "abc" });
  const w = watch([p]);
  const rows = rowsAfter(w, p, "");
  ok("清空密码框只说已清空", rows.length === 1 && rows[0].includes("已清空") && !rows[0].includes("abc"), rows.join("|"));
}

// 5. 无变化就不出回执
{
  const p = el({ type: "password", name: "pwd", value: "abc" });
  const w = watch([p]);
  const rows = rowsAfter(w, p, "abc");
  ok("值没变不出回执", rows.length === 0, JSON.stringify(rows));
}

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
