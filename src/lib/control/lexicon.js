// 词表层：形状直接在运行时从 definitions.js 取，不再生成 JSON 副本。
// 这样“参数长什么样”永远只有一处真源；本文件只补两类人工判断：
// 整名别名（同一件事的另一种叫法）与参数别名（模型的常见写法）。
import { TOOLS } from "../tools/definitions.js";

const OP_ALIAS = {
  navigate: "browser_open",
  scan: "browser_read",
  fill: "browser_type",
};

const ARG_ALIAS = {
  index: "idx", num: "idx", ref: "idx", element: "idx",
  content: "text", message: "text", body: "text",
  href: "url",
};

function shapeOf(d) {
  const o = { type: d.type };
  if (d.required) o.required = true;
  if (d.unless) o.unless = d.unless;
  if (d.int) o.int = true;
  if (d.min !== undefined) o.min = d.min;
  if (d.max !== undefined) o.max = d.max;
  if (d.maxLen !== undefined) o.maxLen = d.maxLen;
  if (d.enum) o.enum = d.enum;
  if (d.def !== undefined) o.def = d.def;
  return o;
}

const ops = {};
for (const [name, t] of Object.entries(TOOLS)) {
  const args = Object.fromEntries(Object.entries(t.args || {}).map(([k, d]) => [k, shapeOf(d)]));
  // 参数别名按动作生效：自己就有这个正式参数时别名自动失效，不产生二义
  const argAlias = {};
  for (const [alias, real] of Object.entries(ARG_ALIAS)) {
    if (Object.hasOwn(args, alias)) continue;
    if (!Object.hasOwn(args, real)) continue;
    argAlias[alias] = real;
  }
  ops[name] = { args, argAlias };
}

// 去前缀是机械规则，不是猜；和人工别名合并，冲突在 audit 里必报
const alias = Object.fromEntries(Object.keys(ops).map((n) => [n.replace(/^browser_/, ""), n]));
for (const [k, v] of Object.entries(OP_ALIAS)) alias[k] = v;

export const LEX = { ops, alias, actActions: TOOLS.browser_act.args.action.enum };

// 生成期/校验期都能用的自检：有冲突就列出来，运行期不许出现二义
export function audit() {
  const bad = [];
  for (const [a, op] of Object.entries(alias)) {
    if (!ops[op]) bad.push("别名 " + a + " 指向不存在的工具 " + op);
    if (ops[a] && a !== op) bad.push("别名 " + a + " 与正式名 " + a + " 撞车");
  }
  for (const [on, v] of Object.entries(ops)) {
    for (const [a, real] of Object.entries(v.argAlias)) {
      if (!Object.hasOwn(v.args, real)) bad.push(on + " 参数别名 " + a + " 指向不存在的 " + real);
    }
  }
  return bad;
}
