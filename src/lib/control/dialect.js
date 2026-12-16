// 方言层：把模型吐出来的文本剥成 (名字, 参数对象)。
// 只认标准 JSON 调用；一行命令那种形态在 parse5 里兜底。
// 以前这里还兼容 Qwen/Harmony 的 <function=> 标签、DSML 的 <invoke name=>、
// Python 的 foo(bar=1)，141 行四套解析器逐层递归剥壳。但本机用的智谱和
// 免费池都走标准 tool_calls / 文本 JSON，那三套永远进不来；真吐 XML 会落到
// 命令解析，报“没有这件工具”，不会静默乱执行。

function takeJson(t) {
  try { return JSON.parse(t); } catch (e) { /* 注释：best-effort —— 整串不是 JSON 时继续找嵌在文本里的那一段 */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  const c = t.indexOf("["), d = t.lastIndexOf("]");
  const hasObj = a >= 0 && b > a, hasArr = c >= 0 && d > c;
  if (!hasObj && !hasArr) return null;
  const from = hasArr && (!hasObj || c < a) ? c : a;
  const to = hasArr && (!hasObj || d > b) ? d : b;
  try { return JSON.parse(t.slice(from, to + 1)); } catch (e) { return null; }
}

function oneJson(x) {
  if (!x || typeof x !== "object") return null;
  const f = x.function && typeof x.function === "object" ? x.function : null;
  const name = typeof x.name === "string" ? x.name
    : f && typeof f.name === "string" ? f.name
    : typeof x.function === "string" ? x.function : null;
  if (!name) return null;
  let args = x.arguments !== undefined ? x.arguments
    : x.parameters !== undefined ? x.parameters
    : x.args !== undefined ? x.args
    : x.input !== undefined ? x.input
    : f && f.arguments !== undefined ? f.arguments : null;
  if (typeof args === "string") {
    const j = takeJson(args);
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    args = j;
  }
  if (args === null || args === undefined) args = {};
  if (typeof args !== "object" || Array.isArray(args)) return null;
  return { name, args };
}

export function candidates(raw) {
  const t = String(raw || "").trim();
  if (!t) return [];
  const j = takeJson(t);
  if (!j) return [];
  const list = Array.isArray(j) ? j : [j];
  const out = [];
  for (const x of list) {
    const r = oneJson(x);
    if (r) out.push({ ...r, shell: "json" });
  }
  return out;
}