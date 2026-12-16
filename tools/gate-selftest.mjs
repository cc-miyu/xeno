import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC = path.join(ROOT, "src");
const BAD = path.join(SRC, "__gate_selftest_bad.js");

function runGates() {
  try {
    return { code: 0, out: execFileSync(process.execPath, [path.join(ROOT, "tools/gates.mjs")], { encoding: "utf8", stdio: "pipe" }) };
  } catch (e) {
    return { code: e.status || 1, out: String(e.stdout || "") + String(e.stderr || "") };
  }
}

const lines = ["export function selftestFat() {"];
for (let i = 0; i < 118; i += 1) lines.push("  void " + i + ";");
lines.push("  try { void 0; } catch (e) { /* 只有注释 */ }");
lines.push("}");
while (lines.length < 301) lines.push("");
fs.writeFileSync(BAD, lines.join("\n") + "\n");
const red = runGates();
fs.rmSync(BAD, { force: true });
const must = ["文件过胖", "函数 selftestFat 过胖", "只有注释的 catch 没有分类"];
const missing = must.filter((x) => !red.out.includes(x));
if (red.code === 0 || missing.length) {
  console.error("SELFTEST FAIL：门禁没有对样本报红，缺 " + missing.join("、"));
  process.exit(1);
}
const green = runGates();
if (green.code !== 0) {
  console.error("SELFTEST FAIL：删掉样本后门禁仍然红");
  console.log(green.out.slice(-800));
  process.exit(1);
}
console.log("SELFTEST OK：301 行文件、121 行函数、只有注释的 catch 全部报红；删掉样本后全绿");
