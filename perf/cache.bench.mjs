import { writeFileSync } from "node:fs";
import { simulate } from "./cache.model.mjs";

const out = simulate({ turns: 100, systemChars: 1200, userChars: 120, answerChars: 140 });
const summary = {
  at: new Date().toISOString(),
  historyChars: out.historyChars,
  turns: out.turns,
  stats: out.stats,
  minSteadyRate: Math.min(...out.per.filter((x) => !x.cold).map((x) => x.rate)),
  perTurn: out.per,
};
console.log(JSON.stringify({ historyChars: out.historyChars, turns: out.turns, stats: out.stats, minSteadyRate: summary.minSteadyRate }, null, 2));
writeFileSync(new URL("./cache-results.json", import.meta.url), JSON.stringify(summary, null, 2) + "\n");
