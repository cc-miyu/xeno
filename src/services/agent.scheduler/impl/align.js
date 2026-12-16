// 文本对齐：把「已经上屏的字」和「备用给的全部字」接起来。
// 能接上只发增量；接不上整段换，绝不把两段话硬粘成一句。
export function splice(prev, next) {
  const a = String(prev || "");
  const b = String(next || "");
  if (!b) return { mode: "wait", text: "" };
  if (!a) return { mode: "reset", text: b };
  if (b === a) return { mode: "wait", text: "" };
  if (b.startsWith(a)) return { mode: "append", text: b.slice(a.length) };
  if (a.startsWith(b)) return { mode: "wait", text: "" };
  const cap = Math.min(a.length, b.length, 160);
  const floor = Math.min(a.length, b.length);
  for (let k = cap; k >= 8; k -= 1) {
    if (a.slice(-k) !== b.slice(0, k)) continue;
    // 只有 90% 以上重叠才许接；剩下 10% 的差异足够把一句话、一段 JSON 接坏。
    if (k / Math.max(1, floor) >= 0.9) return { mode: "append", text: b.slice(k) };
    break;
  }
  return { mode: "reset", text: b };
}
