import { historyPlan } from "../src/services/agent.loop/index.js";

const n = Number(process.argv[2] || 1500);
const count = Number(process.argv[3] || 20);
const rows = [];
for (let i = 0; i < count; i += 1) {
  rows.push({ role: i % 2 ? "assistant" : "user", content: "第" + i + "条" + "字".repeat(Math.max(0, n - 3)) });
}
let oldChars = 0;
const keep = [];
for (let i = rows.length - 1; i >= 0 && keep.length < 8; i -= 1) {
  const x = rows[i].content.length;
  if (keep.length && oldChars + x > 12000) break;
  keep.unshift(rows[i]);
  oldChars += x;
}
const p = historyPlan(rows);
const oldTotal = oldChars + 2038;
const newTotal = p.messages.reduce((a, r) => a + String(r.content).length, 0) + p.memoChars + 2038;
console.log(JSON.stringify({
  rows: count, row_chars: n,
  old_chars: oldTotal, new_chars: newTotal,
  cut_pct: Math.round((1 - newTotal / oldTotal) * 1000) / 10,
  tail: p.tailChars, memo: p.memoChars, dropped: p.dropped,
}));
