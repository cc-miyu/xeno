// 装配层：方言 → 候选 → 逐个按参数层落位。就三行职责，不再兼任理解。
// 一条铁律：全部候选都落不了就明确拒绝，绝不退到自然语言去猜动词。
import { candidates } from "./dialect.js";
import { resolve } from "./resolve.js";
import { LEX } from "./lexicon.js";
import { command } from "./command.js";
import commands from "../../../contracts/commands.json" with { type: "json" };

export function lexicon() { return LEX; }

export function parse(raw, lex, body) {
  const L = lex || lexicon();
  const cands = candidates(raw);
  // 认不出任何调用形态，就按“一行命令”这套方言解；两种输入形态在这一处汇合
  if (!cands.length) { const r = command(raw, body, commands.usage); if (r._verb) delete r._verb; return r; }
  let best = null;
  for (const c of cands) {
    const r = resolve(L, c.name, c.args);
    if (r.name) return { ...r, shell: c.shell };
    if (!best) best = r;
    if (r.error === "MISSING_ARG") best = r;
  }
  return { ...best, shell: cands[0].shell };
}
