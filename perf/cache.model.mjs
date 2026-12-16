// 纯前缀缓存模型：不调上游，只算相邻请求的最长公共前缀。
// 这是客户端能确定的上限，真实 cached_tokens 仍以网关 usage 为准。
import { HISTORY_CHARS, historyPlan } from "../src/services/agent.loop/index.js";
import { createCacheMeter } from "../src/services/transport.gateway/impl/cache.js";

const chars = (m) => String((m && m.content) || "").length;

export function simulate(opt) {
  const turns = Math.max(2, Number(opt && opt.turns) || 100);
  const system = "S".repeat(Math.max(1, Number(opt && opt.systemChars) || 1200));
  const user = Math.max(20, Number(opt && opt.userChars) || 100);
  const answer = Math.max(20, Number(opt && opt.answerChars) || 120);
  const rows = [];
  const meter = createCacheMeter();
  const per = [];
  let prev = null;
  for (let i = 1; i <= turns; i += 1) {
    const plan = historyPlan(rows);
    const current = "当前问题" + i + "字".repeat(Math.max(1, user - 20));
    const messages = [{ role: "system", content: system }, ...plan.messages, { role: "user", content: (plan.memo ? plan.memo + "\n\n" : "") + current }];
    let lcp = 0;
    while (prev && lcp < prev.length && lcp < messages.length && String(prev[lcp].content) === String(messages[lcp].content)) lcp += 1;
    const cached = prev ? prev.slice(0, lcp).reduce((a, m) => a + chars(m), 0) : 0;
    const total = messages.reduce((a, m) => a + chars(m), 0);
    const note = meter.note("replay", { in: total, cached });
    per.push({ turn: i, messages: messages.length, cached, total, rate: note ? note.rate : 0, hit: !!(note && note.hit), cold: !!(note && note.cold) });
    prev = messages;
    rows.push({ role: "user", content: "用户问题" + i + "字".repeat(Math.max(1, user - 20)) });
    rows.push({ role: "assistant", content: "回答" + i + "字".repeat(Math.max(1, answer - 20)) });
  }
  return { turns, historyChars: HISTORY_CHARS, per, stats: meter.snapshot() };
}

