import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// 路由覆盖基准：只跑本地词表 + 候选收窄，不调模型、不碰浏览器。
// 输出是“确定性路由的 top1/top3/allow 覆盖率”，不是线上选工具命中率。
// 线上命中率要靠 executor.history 的 trace 字段持续回收，不能拿这个表冒充。

import { commandRoute, allowedVerbs, wantsTools, modeOf } from "../src/lib/intent/index.js";

const cases = JSON.parse(fs.readFileSync(new URL("../contracts/intent-corpus.json", import.meta.url), "utf8")).cases;


const rows = cases.map((c) => {
  const r = commandRoute(c.text, c.mode, 10);
  const allow = allowedVerbs(r);
  return {
    text: c.text,
    mode: c.mode,
    want: c.want,
    avoid: c.avoid || [],
    top1: r.commands[0] || "",
    top3: r.commands.slice(0, 3),
    allow,
    top1ok: c.want.includes(r.commands[0]),
    top3ok: c.want.some((v) => r.commands.slice(0, 3).includes(v)),
    allowok: c.want.every((v) => allow.includes(v)),
    avoidok: (c.avoid || []).every((v) => !allow.includes(v)),
  };
});

const rate = (key) => Math.round(rows.filter((r) => r[key]).length / rows.length * 1000) / 10;
const avgAllow = Math.round(rows.reduce((n, r) => n + r.allow.length, 0) / rows.length * 10) / 10;

// 上面按夹具给定 mode 跑，便于看命令排序；这里再走生产真实路径：
// 先 wantsTools 决定挂不挂工具，再 modeOf 判模式，最后才 commandRoute。
// 两者都报告，避免把“夹具里指定了 mode”伪装成线上链路。
const production = cases.map((c) => {
  const need = wantsTools({ toolMode: "auto" }, c.text);
  const mode = modeOf(c.text, need);
  const allow = allowedVerbs(commandRoute(c.text, mode, 10));
  return { text: c.text, need, mode, allow, allowok: c.want.every((v) => allow.includes(v)) };
});
const prodAllowPct = Math.round(production.filter((r) => r.allowok).length / production.length * 1000) / 10;

const result = ({
  n: rows.length,
  top1_pct: rate("top1ok"),
  top3_pct: rate("top3ok"),
  allow_pct: rate("allowok"),
  avoid_pct: rate("avoidok"),
  avg_allow: avgAllow,
  prod_allow_pct: prodAllowPct,
  prod_misses: production.filter((r) => !r.allowok),
  misses: rows.filter((r) => !r.top1ok || !r.allowok || !r.avoidok).map((r) => ({
    text: r.text, want: r.want, avoid: r.avoid || [], top1: r.top1, top3: r.top3, allow: r.allow,
  })),
  note: "本地词表覆盖基准；allow 是夹具指定 mode 的命令覆盖，prod_allow 是 wantsTools→modeOf→commandRoute 的实际路径覆盖；两者都不是线上模型命中率",
});
console.log(JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "routing-results.json"), JSON.stringify(result, null, 2) + "\n");
