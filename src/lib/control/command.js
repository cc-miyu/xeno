// 命令行方言：把“一行命令”当成第四种输入形态，解成 (工具名, 参数) 交给同一个参数层。
// 字段表来自 definitions；落位顺序就是书写顺序，规则只有三条：
// 数字→第一个空着的数字位，但定位位（idx/nth）只有后面还跟着内容时才算编号：光一个数字是要填的字。枚举值→枚举位，其余→文字位。
import { words, urlArg, PAGE_ACTIONS } from "../commands/utils.js";
import { LEX } from "./lexicon.js";

const ERR = (t) => ({ error: t });
const NUM = (v) => (/^\d+$/.test(v) ? Number(v) : /^-?\d+\.\d+$/.test(v) ? Number(v) : null);
const under = (s) => String(s).replace(/-/g, "_");
const LOCATOR = new Set(["idx", "nth"]);
const LOOKS_URL = (s) => /:\/\//.test(s) || /^[\w.-]+\.\w+/.test(s) || /^(about|file|data):/.test(s);

// 秒数写法：5s / 5000ms / 3000
const ms = (v) => {
  const m = String(v).match(/^([0-9.]+)(ms|s)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? (m[2] === "s" ? Math.round(n * 1000) : Math.round(n)) : null;
};

const DEFAULTS = {
  browser_open: { active: true },
  browser_scroll: { direction: "down" },
  browser_tab: { action: "list" },
  browser_type: { submit: false },
};

// 后面还有没有要落进文字位的词：开关后面那个词是它的值，不算内容。
function hasContent(t, i) {
  for (let j = i + 1; j < t.length; j++) {
    if (t[j].startsWith("--")) { if (t[j].indexOf("=") < 0) j++; continue; }
    return true;
  }
  return false;
}

function fieldOf(shape, alias, key) {
  const k = under(key);
  if (Object.hasOwn(shape, k)) return k;
  if (Object.hasOwn(alias, k)) return alias[k];
  const hit = Object.keys(shape).filter((n) => n.startsWith(k + "_"));
  return hit.length === 1 ? hit[0] : null;
}

function mapVerb(verb) {
  const full = "browser_" + verb;
  if (Object.hasOwn(LEX.ops, full)) return full;
  return Object.hasOwn(LEX.alias, verb) ? LEX.alias[verb] : null;
}

// 值按字段声明类型落：数字位转数字（--timeout 走毫秒），url 位补协议，act 一律原样
function put(op, f, d, v) {
  if (d.type === "number") return f.endsWith("_ms") ? ms(v) : NUM(v);
  if (d.type === "string" && f === "url") return urlArg(v);
  return v;
}

// ── token 落位 ────────────────────────────────────────────────────────────
// 一个 token 有五种解释：开关、内联赋值、数字、枚举值、文字。
//
// 这是语法不是语义：五种解释互斥，不存在"两个都像"，所以这里不用打分器。
// 但"先试哪个"原来是 for 循环里一串 continue，主循环 39 行、认知复杂度 69 ——
// 加一种写法就要在中间插一段，插错位置整条命令就变了意思。
//
// 现在顺序是数据里的一张表：加一种写法加一行，不动主循环。
// 每个 land 的返回值只有三种：NEXT（不是我，试下一行）/ 数字（已落位，再吃掉几个 token）/ {error}。
const NEXT = Symbol("next");
const STAY = 0;

function landFlag(c) {
  const { tok, t, i, op, shape, alias, args } = c;
  const eq = tok.indexOf("=");
  const f = fieldOf(shape, alias, eq > 0 ? tok.slice(2, eq) : tok.slice(2));
  if (!f) return ERR("没有这个开关 " + tok);
  if (eq > 0) { args[f] = put(op, f, shape[f], tok.slice(eq + 1)); return STAY; }
  if (shape[f].type === "boolean") { args[f] = true; return STAY; }
  if (t[i + 1] === undefined) return ERR(tok + " 缺值");
  args[f] = put(op, f, shape[f], t[i + 1]);
  return 1;
}

function landInline(c) {
  const { tok, op, shape, alias, args, raw } = c;
  const eq = tok.indexOf("=");
  const sf = fieldOf(shape, alias, tok.slice(0, eq));
  if (!sf) return NEXT;
  const v = tok.slice(eq + 1);
  // act 的参数原样交下去，只有 url 例外：尖括号与裸域名必须在这里补协议
  args[sf] = raw ? (sf === "url" ? urlArg(v) : v) : put(op, sf, shape[sf], v);
  return STAY;
}

function landNumber(c) {
  const { tok, t, i, op, shape, args } = c;
  const nf = Object.keys(shape).find((k) => shape[k].type === "number" && args[k] === undefined
    && !(LOCATOR.has(k) && Object.hasOwn(shape, "text") && !hasContent(t, i)));
  if (!nf) return NEXT;
  args[nf] = put(op, nf, shape[nf], tok);
  return STAY;
}

function landEnum(c) {
  const { tok, shape, args } = c;
  const ef = Object.keys(shape).find((k) => shape[k].type === "enum" && shape[k].enum.includes(tok) && args[k] === undefined);
  if (!ef) return NEXT;
  args[ef] = tok;
  return STAY;
}

// 文字位：第一次开一个空着的字符串位，之后同一个位累加，保留原空格
function landWord(c) {
  const { tok, op, shape, args } = c;
  const tf = c.used && shape[c.used] && shape[c.used].type === "string" && c.used !== "url"
    ? c.used
    : Object.keys(shape).find((k) => shape[k].type === "string" && args[k] === undefined) || c.used;
  if (!tf) return ERR(tok + " 放不下");
  // 描述位只认 --by_text=… 开关：裸词落进去会把 "click abc" 静默变成按文字点，
  // 宁可报“放不下”，让调用方补开关。
  if (tf === "by_text") return ERR(tok + " 放不下；带空格的描述要用引号：--by_text \"整句描述\"");
  if (args[tf] !== undefined && args[tf] !== "") args[tf] = args[tf] + " " + tok;
  else args[tf] = put(op, tf, shape[tf], tok);
  c.used = tf;
  return STAY;
}

const LANDS = [
  { when: (c) => c.tok.startsWith("--"), land: landFlag },
  { when: (c) => c.tok.indexOf("=") > 0, land: landInline },
  { when: (c) => NUM(c.tok) !== null, land: landNumber },
  { when: () => true, land: landEnum },
  { when: () => true, land: landWord },
];

export function run(verb, t, body) {
  const op = mapVerb(verb);
  if (!op) return ERR("没有这个命令「" + verb + "」");
  const shape = LEX.ops[op].args;
  const args = {};
  const ctx = { op, shape, alias: LEX.ops[op].argAlias || {}, args, raw: op === "browser_act", used: "", t, i: 0, tok: "" };

  // body 先落位：html 的正文排在开关之前
  const bodyText = String(body == null ? "" : body).trim();
  if (bodyText) {
    const f = Object.keys(shape).find((n) => shape[n].type === "string" && n !== "url");
    if (!f) return ERR("正文放不下");
    args[f] = bodyText;
    ctx.used = f;
  }
  // type 结尾一个 enter 就是提交，命令行里唯一的书写约定
  let tail = false;
  if (Object.hasOwn(shape, "submit") && t.length > 1 && t[t.length - 1] === "enter") {
    tail = true;
    t = t.slice(0, -1);
    ctx.t = t;
  }

  for (let i = 0; i < t.length; i++) {
    ctx.i = i;
    ctx.tok = t[i];
    let r = NEXT;
    for (const spec of LANDS) {
      if (!spec.when(ctx)) continue;
      r = spec.land(ctx);
      if (r !== NEXT) break;
    }
    if (r && r.error) return r;
    // 数字是"再多吃掉几个 token"（开关带值吃掉 1 个），其余一律原地不动。
    if (typeof r === "number") i += r;
  }
  if (tail) args.submit = true;

  // tab 的第一段必须是动作名或编号，否则“tab dance”会静默变成“开个叫 dance 的标签页”
  if (op === "browser_tab") {
    const first = t[0];
    if (first && NUM(first) === null && !shape.action.enum.includes(first) && !LOOKS_URL(first)) {
      return ERR("tab 只有 " + shape.action.enum.join("/"));
    }
  }
  // act 的页面动作必须有落点；坐标类与滚动不需要
  if (ctx.raw && PAGE_ACTIONS.has(args.action) && !["scroll", "click_at", "hover_at"].includes(args.action)) {
    if (args.idx === undefined && args.selector === undefined && args.by_text === undefined && args.role === undefined && args.x === undefined) {
      return ERR("act " + args.action + " 要编号或 selector/by_text/role/x");
    }
  }
  // wait 必须带一个等待目标，否则等的是“空气”，回执却写成功
  if (op === "browser_wait" && args.text === undefined && args.selector === undefined) {
    return ERR("wait 要 --text 或 --selector");
  }

  for (const [k, v] of Object.entries(DEFAULTS[op] || {})) if (args[k] === undefined) args[k] = v;
  const missing = Object.keys(shape).filter((k) => shape[k].required
    && args[k] === undefined && !(shape[k].unless && args[shape[k].unless] !== undefined));
  if (missing.length) return ERR(op + " 缺 " + missing.join(","));
  return { name: op, args };
}

export function command(line, body, usage) {
  const raw = String(line || "").trim();
  if (!raw) return ERR("空命令。用法：" + usage);
  const parts = words(raw);
  const head = String(parts[0] || "");
  const verb = under((head.startsWith("/") && head.length > 1 ? head.slice(1) : head).toLowerCase());
  if (!mapVerb(verb)) return ERR("没这个命令「" + verb + "」。用法：" + usage);
  const r = run(verb, parts.slice(1), body);
  return r.error ? r : { ...r, _verb: verb };
}
