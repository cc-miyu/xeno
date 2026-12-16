// 回归：disabled / aria-disabled / inert 的 checkbox、radio 走 check 动作必须明确报“禁用”，
// 不能 el.click() 成 no-op 后还回执“勾上了/取消了”。
// 运行：node qa/test-check-disabled.mjs
import { JSDOM } from "jsdom";
import { createEditActions } from "../src/services/browser.page/impl/actions-edit.js";

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}${detail ? "\n    " + detail : ""}`);
};
const mk = (html, sel) => {
  const dom = new JSDOM(`<body>${html}</body>`);
  const w = dom.window;
  const d = w.document;
  const el = d.querySelector(sel);
  const stub = { d, w, targetOf: () => el, setValue() {}, pickOption() {}, LABEL: () => "同意", viewOf: () => w };
  return { el, actions: createEditActions(stub, async () => "") };
};

// 1. disabled checkbox：勾上必须报错，不能假成功
{
  const { el, actions } = mk(`<input type="checkbox" id="cb" disabled><label for="cb">同意</label>`, "#cb");
  let err = null, ret = "";
  try { ret = actions.check({ idx: 1 }, true); } catch (e) { err = e; }
  ok("disabled checkbox 勾上会报错", !!err && err.code === "E_TOOL_FAIL" && /禁用/.test(err.message), JSON.stringify(err ? err.message : ret));
  ok("disabled checkbox 状态没变", el.checked === false, String(el.checked));
}

// 2. disabled 且已勾选：取消也必须报错
{
  const { el, actions } = mk(`<input type="checkbox" id="cb" disabled checked><label for="cb">同意</label>`, "#cb");
  let err = null, ret = "";
  try { ret = actions.check({ idx: 1 }, false); } catch (e) { err = e; }
  ok("disabled checkbox 取消会报错", !!err && err.code === "E_TOOL_FAIL" && /禁用/.test(err.message), JSON.stringify(err ? err.message : ret));
  ok("disabled checkbox 保持勾选", el.checked === true, String(el.checked));
}

// 3. aria-disabled 与 inert 子树同样拦住
{
  const { actions } = mk(`<input type="checkbox" id="cb" aria-disabled="true">`, "#cb");
  let err = null;
  try { actions.check({ idx: 1 }, true); } catch (e) { err = e; }
  ok("aria-disabled checkbox 报禁用", !!err && /禁用/.test(err.message), JSON.stringify(err ? err.message : "没报错"));
}
{
  const { actions } = mk(`<div inert><input type="checkbox" id="cb"></div>`, "#cb");
  let err = null;
  try { actions.check({ idx: 1 }, true); } catch (e) { err = e; }
  ok("inert 内 checkbox 报禁用", !!err && /禁用/.test(err.message), JSON.stringify(err ? err.message : "没报错"));
}

// 4. disabled radio 也拦
{
  const { actions } = mk(`<input type="radio" id="r" name="g" disabled>`, "#r");
  let err = null;
  try { actions.check({ idx: 1 }, true); } catch (e) { err = e; }
  ok("disabled radio 报禁用", !!err && /禁用/.test(err.message), JSON.stringify(err ? err.message : "没报错"));
}

// 5. 正常 checkbox 仍然能勾上
{
  const { el, actions } = mk(`<input type="checkbox" id="cb"><label for="cb">同意</label>`, "#cb");
  const ret = actions.check({ idx: 1 }, true);
  ok("正常 checkbox 能勾上", el.checked === true && /勾上了/.test(ret), JSON.stringify(ret));
}

console.log(`\n${pass} 过 ${fail} 不过`);
process.exit(fail ? 1 : 0);
