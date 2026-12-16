import { isLocalHost } from "../net.js";
import actions from "../../../contracts/actions.json" with { type: "json" };

export const PAGE_ACTIONS = new Set(actions.page);
export const WAIT_OPTS = new Set(["--text", "--selector", "--timeout"]);
export const WAIT_KEYS = new Set(["text", "selector", "timeout"]);
export const SCROLL_DIRS = new Set(["up", "down", "top", "bottom"]);
export const TAB_ACTS = new Set(["list", "switch", "new", "close"]);
export const QUERY_KINDS = new Set(["text", "html", "links", "forms", "inputs", "selection", "attrs", "style", "outline", "count"]);
export const STORAGE_AREAS = new Set(["cookie", "local", "session"]);
export const STORAGE_ACTS = new Set(["list", "get", "set", "remove", "clear"]);
export const CLIP_ACTS = new Set(["read", "write"]);
export const DATA_KINDS = new Set(["downloads", "history", "bookmarks"]);
export const DATA_ACTS = new Set(["list", "search", "add", "remove", "clear", "start", "cancel", "erase", "open"]);
const WS = /\s/;

export function words(s) {
  const out = [];
  let cur = "";
  let q = "";
  for (const ch of String(s || "")) {
    if (q) {
      if (ch === q) { q = ""; continue; }
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") { q = ch; continue; }
    if (WS.test(ch)) { if (cur) { out.push(cur); cur = ""; } continue; }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

export const asNum = (x) => {
  const n = Number(x);
  return Number.isFinite(n) && String(x).trim() !== "" ? n : NaN;
};

export const kv = (list) => {
  const out = {};
  for (const t of list) {
    const i = String(t).indexOf("=");
    if (i > 0) out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
};

// 本机端口默认是 http：用户打 localhost:3000 时给 https 会直接撞 SSL 错误，
// 页面打不开，回执却写着“开了”。只认这几种本机写法，不做泛化猜测。

export const urlArg = (raw) => {
  const u = (raw || "").trim().replace(/^<+|>+$/g, "").replace(/[。，,；;]+$/, "");
  // 空值不能变成 "https://"：那会拼出一个只有协议头的 URL，
  // 落到 getAll({url}) 或 tabs.create 上是难查的失败。空就是空，让调用方判空。
  if (!u) return "";
  if (/^(https?|about|file|data):/i.test(u)) return u;
  const rest = u.replace(/^\/\//, "");
  return (isLocalHost(rest) ? "http://" : "https://") + rest;
};
