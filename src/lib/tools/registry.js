import { TOOLS, BASE_SET } from "./definitions.js";
import { parseCommand, TOOL_NAME, USAGE } from "../commands.js";
import { parse as parseCall } from "../control/parse5.js";
import { dictOf } from "../../core/table.js";
import commands from "../../../contracts/commands.json" with { type: "json" };

export { TOOL_NAME, USAGE, BASE_SET };

export const ALL_TOOLS = Object.keys(TOOLS);
const hasTool = (n) => Object.prototype.hasOwnProperty.call(TOOLS, n);
export const toolOf = (n) => (hasTool(n) ? TOOLS[n] : null);

const BY_VERB = dictOf((commands.verbs || []).map((v) => [v.verb, v.tool]));
const USAGE_BY_TOOL = dictOf((commands.verbs || []).map((v) => [v.tool, v.usage]));
// 契约里的 18 个动词。不再按“本轮猜中的意图”裁剪成 10 个，
// 也不再靠正则给它们排序；这就是模型能看到的全集。
export const ALL_VERBS = Object.freeze((commands.verbs || []).map((v) => v.verb));

export function canonical(name) {
  // 执行器和模型调用多数已经传规范名；先按原串查一次，省掉 String/trim 的分配。
  // 带空白、别名或非字符串再走原来的清洗与候选。
  if (typeof name === "string" && hasTool(name)) return name;
  const s = String(name || "").trim();
  if (!s) return "";
  // 绝大多数调用已经是规范名；先查一次，省掉三条候选字符串的分配。
  if (hasTool(s)) return s;
  const candidates = [
    s.replace(/^mcp__browser__/, "browser_").replace(/^browserbrowser_/, "browser_"),
    "browser_" + s.replace(/^browser_/, ""),
  ];
  for (const c of candidates) if (hasTool(c)) return c;
  return "";
}


// 模式能执行什么，是执行器和路由候选共用的同一张表；不要再各写一份。
export const MODE_EFFECT = {
  // chat 是纯聊天，执行端一个工具都不放。以前靠“模型看不到工具就调不出来”，
  // 赌的是模型不凭空编工具名；执行器是最后一道闸，这里必须真拦。
  chat: [],
  inspect: ["read", "net"],
  research: ["read", "net", "nav"],
};
export function effectAllowed(mode, name, effect) {
  const cap = MODE_EFFECT[String(mode || "")];
  if (!cap) return true;
  // 巡检/调研的 html 只开新标签落报告，不改当前页；执行器原来的特判也收在这里。
  if (["inspect", "research"].includes(mode) && String(name || "") === "browser_html") return true;
  const e = String(effect || "");
  return !e || cap.includes(e);
}

// 工具级 effect 是粗粒度；storage/data/clip/tab/act 同一工具里既有读也有写。
// 执行前按 action 再算一次，避免把 “storage list” 当成破坏性操作拦掉。
const READ_ACTIONS = {
  browser_storage: ["list", "get"],
  browser_data: ["list", "search", "open"],
  browser_clip: ["read"],
  browser_tab: ["list"],
  browser_act: ["list_windows"],
};

export function effectOf(name, args, known) {
  const exact = typeof name === "string" && hasTool(name) ? name : "";
  const n = exact || canonical(name);
  // 执行器手里已经拿着 tool 对象；传进来就不再查一次表。
  const t = known || (n ? TOOLS[n] : null);
  if (!t) return "";
  const a = args || {};
  const read = READ_ACTIONS[n];
  const act = String(a.action || "");
  if (read && read.includes(act)) return "read";
  // 路由层手里没有 action（传的是空 args），但表里这个工具的每个动作都是读：
  // 不能因为“没给 action”就把它判成写，否则 inspect 模式连 list 都拿不到。
  if (read && !act) return "read";
  return t.effect || "";
}

export function toolsOfVerbs(verbs) {
  return (verbs || []).map((v) => BY_VERB[String(v || "").toLowerCase()]).filter(Boolean);
}

const short = (n) => String(n || "").replace(/^browser_/, "");
const cut = (s, n) => {
  const v = String(s || "").replace(/\s+/g, " ").trim();
  return v.length > n ? v.slice(0, n - 1) + "…" : v;
};

// 名称、说明、用法都是静态目录；每一行只在模块加载时格式化一次。
// 以前每轮拼提示词都重跑 cut 的正则和切片，内容一直不变，纯属重复劳动。
const CATALOG_ROW = {};
const CANDIDATE_ROW = {};
for (const n of ALL_TOOLS) {
  const t = TOOLS[n] || {};
  const use = cut(USAGE_BY_TOOL[n] || "", 76);
  CATALOG_ROW[n] = "- " + short(n) + "：" + cut(t.brief || t.desc || "", 42)
    + (use ? "｜" + use : "")
    + (t.irreversible ? "｜不可逆：" + cut(t.irreversible, 44) : "");
  const useC = cut(USAGE_BY_TOOL[n] || "", 120);
  const notFor = cut(t.notFor || "", 96);
  const ret = cut(t.returns || "", 64);
  CANDIDATE_ROW[n] = "- " + short(n) + "：" + cut(t.brief || t.desc || "", 56)
    + (useC ? "\n  用法：" + useC : "")
    + (notFor ? "\n  不要：" + notFor : "")
    + (t.irreversible ? "\n  不可逆：" + t.irreversible : "")
    + (ret ? "\n  返回：" + ret : "");
}

// 常驻目录：只给“名称 + 一句职责 + 最短用法”。参数、禁用场景、返回值不在这里，
// 由 candidateDoc 按本轮候选下发。这样系统提示的稳定前缀不随每轮意图变化，
// 既保住供应商前缀缓存，又不让模型一次面对 18 套完整说明。
export function catalogDoc(names) {
  const list = (names || []).map(canonical).filter(Boolean);
  if (!list.length) return "";
  const rows = list.map((n) => CATALOG_ROW[n] || "");
  return "- miyu(cmd[,body])：一行命令；body 只放 html 的 HTML。\n"
    + "工具目录（常驻，只用来认识工具；本轮真正能执行的只有用户消息里「本轮可用命令」那一行，目录里有、那一行没列的，调了会被拒）：\n" + rows.join("\n");
}

// 工具说明：不再按“本轮猜中的意图”裁剪成 4–6 个。
// 以前候选缺一项，模型就会调一个不存在的命令、拿 E_TOOL_ROUTE 白烧一格；
// 多几百字的目录比白跑一轮便宜得多。notFor 是负样本，必须和用法一起出现。
export function candidateDoc(verbs, limit) {
  const cap = Math.max(1, Math.min(24, Number(limit) || 6));
  const names = [];
  for (const n of toolsOfVerbs(verbs)) {
    if (!names.includes(n)) names.push(n);
    if (names.length >= cap) break;
  }
  if (!names.length) return "";
  const rows = names.map((n) => CANDIDATE_ROW[n] || "");
  return "可用工具（全量）：\n" + rows.join("\n");
}

const ONE = {
  type: "function",
  function: {
    name: TOOL_NAME,
    description: "操作浏览器的一行命令。可用：" + USAGE,
    parameters: {
      type: "object",
      properties: {
        cmd: { type: "string", description: "整行命令，例如 read、click 12、type 3 你好" },
        body: { type: "string", description: "多行内容（html 的 HTML）；短命令不用填" },
      },
      required: ["cmd"],
    },
  },
};

const ONE_DEFS = Object.freeze([ONE]);

export function toolDefs(names) {
  // 对外只有一件 miyu 工具；names 只决定“挂不挂”，不决定挂哪件。
  // 以前这里把 18 个名字逐个 canonical 一遍，结果还是 [ONE]。
  return names && names.length ? ONE_DEFS : [];
}

export function normalizeCall(name, args) {
  const nm = String(name || "");
  const a = args || {};
  if (nm === TOOL_NAME || nm === "miyu-sidebar" || nm === "browser") {
    // 输入形态决定走哪条：认得出是“工具调用（JSON/XML/Python 等方言）”就交给控制层，
    // 认不出才按一行命令解析。控制层对不认识的输入只回拒绝，不会猜。
    const call = parseCall(a.cmd, null, a.body);
    if (call.name) return { name: call.name, args: call.args };
    return parseCommand(a.cmd, a.body);
  }
  return { name: canonical(nm) || nm, args: a };
}

// 工具表是静态目录：状态页每次打开都重算 18 个对象纯属重复。
// 这里只建一次，调用方只读；跨端口发送时由结构化克隆复制，不会被 UI 改坏。
const TABLE = ALL_TOOLS.map((k) => ({
  name: k,
  group: TOOLS[k].group,
  safe: !!TOOLS[k].safe,
  effect: TOOLS[k].effect || "",
  stateful: !!TOOLS[k].stateful,
  concurrency: TOOLS[k].concurrency || (TOOLS[k].safe ? "safe" : "serial"),
  resident: !!TOOLS[k].resident,
}));

export function table() {
  return TABLE;
}
