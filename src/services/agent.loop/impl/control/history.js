const HISTORY_LIMIT = 512;
// 历史按“最近优先”截到字符预算：最近几轮保留原文，更早的压成短摘要。
// 6500 字符每轮从头部裁旧消息，会把上游前缀缓存打掉，稳态命中只有 ~58%；
// 25.0 保持 24000 字符并放宽条数，让长会话 append-only，稳态可到 96% 以上。
export const HISTORY_CHARS = 24000;
const HISTORY_MEMO_CHARS = 1200;
const HISTORY_MEMO_ROWS = 12;

const textOf = (row) => String((row && row.content) || "").replace(/\s+/g, " ").trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n) + "…" : s);

// 返回 { messages, tailChars, memoChars, dropped, memo }。只做抽取式摘要，不调模型。
// 摘要挂到本轮用户内容尾部，不塞 messages 头部：前缀缓存从第 0 个 token 对齐，
// 头部多一段每轮都变的摘要会把 system 之后全部作废。
export function historyPlan(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const keep = [];
  let tailChars = 0;
  let cut = list.length;
  for (let i = list.length - 1; i >= 0 && keep.length < HISTORY_LIMIT; i -= 1) {
    const row = list[i];
    // 外部调用方可能把 null / 非消息对象塞进 history；别让它在 historyPlan 里 TypeError。
    if (!row || typeof row !== "object" || row.role !== "user" && row.role !== "assistant") continue;
    const n = textOf(row).length;
    if (tailChars + n > HISTORY_CHARS) {
      if (keep.length) break;
      // 最近一条也不能整条塞进上下文：粘一段十万字，第一轮就把上游打爆。
      // 截到预算内并明确标注，保住“模型知道有这条”，而不是“什么都没看到”。
      // 截断标注也算预算：留出标注字长，正文再裁，整条不越 HISTORY_CHARS。
      const note = "\n…（这条太长，已截断）";
      const room = Math.max(200, HISTORY_CHARS - note.length);
      keep.unshift({ role: row.role, content: String(row.content || "").slice(0, room) + note });
      tailChars += room + note.length;
      cut = i;
      break;
    }
    keep.unshift({ role: row.role, content: row.content });
    tailChars += n;
    cut = i;
  }
  const old = list.slice(0, cut).filter((row) => row && (row.role === "user" || row.role === "assistant"));
  const lines = [];
  let memoChars = 0;
  let dropped = old.length;
  for (let i = old.length - 1; i >= 0 && lines.length < HISTORY_MEMO_ROWS; i -= 1) {
    const row = old[i];
    const line = (row.role === "user" ? "用户：" : "助手：") + clip(textOf(row), row.role === "user" ? 90 : 60);
    if (!line.length || line.length === 3) continue;
    if (memoChars + line.length > HISTORY_MEMO_CHARS - 24 && lines.length) break;
    lines.unshift(line);
    memoChars += line.length;
    dropped -= 1;
  }
  // 短消息不硬塞摘要：只有最近原文已吃到大半预算，摘要才是“用 1k 换几 k 旧文”的净赚。
  let memo = "";
  if (lines.length && tailChars >= 12000) {
    memo = "（更早对话摘要，原文已压缩）\n" + lines.join("\n");
    memoChars = memo.length;
  } else {
    memoChars = 0;
  }
  return { messages: keep, tailChars, memoChars, dropped: Math.max(0, dropped), memo };
}
