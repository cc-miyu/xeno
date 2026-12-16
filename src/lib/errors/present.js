import { coerce } from "./coerce.js";
import { CODES, rowOf } from "./catalog.js";

const MAX_DETAIL = 220;

// 按「字素」截断，不按 UTF-16 码元。
// slice(0, 220) 会切在 emoji 的代理对中间，用户看到的是一个 �；
// 家族 emoji（👨‍👩‍👧 由多个码点 + ZWJ 组成）还会被切成半截人。
let SEG;
function clipText(s, max) {
  if (s.length <= max) return s;
  if (SEG === undefined) SEG = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter() : null;
  // 没有 Segmenter 时退到按码点切：至少不产生孤立代理项。
  const parts = SEG ? SEG.segment(s) : Array.from(s, (ch) => ({ segment: ch }));
  const cut = max - 1;
  let out = "";
  for (const p of parts) {
    if (out.length + p.segment.length > cut) break;
    out += p.segment;
  }
  return out + "…";
}

export function present(e) {
  const err = coerce(e);
  const row = rowOf(err.code) || CODES.E_INTERNAL;
  const detail = clipText(String(err.message || "").replace(/\s+/g, " "), MAX_DETAIL);
  return {
    code: err.code,
    title: row.title,
    tip: row.tip,
    detail,
    retryable: row.retryable,
    traceId: err.traceId || "",
  };
}

export function presentText(e) {
  const p = present(e);
  const body = p.detail && p.detail !== p.title ? "：" + p.detail : "";
  return p.code + " · " + p.title + body + (p.tip ? "（下一步：" + p.tip + "）" : "");
}
