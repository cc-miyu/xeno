import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const QADIR = path.join(ROOT, "qa");
const files = fs.existsSync(QADIR)
  ? fs.readdirSync(QADIR).filter((n) => /^test-.*\.mjs$/.test(n)).sort().map((n) => path.join(QADIR, n))
  : [];
for (const extra of ["gate-check.mjs"]) {
  const p = path.join(QADIR, extra);
  if (fs.existsSync(p)) files.push(p);
}
if (!files.length) {
  console.error("qa 下没有找到回归测试脚本");
  process.exit(1);
}
let failed = 0;
for (const file of files) {
  console.log("\n=== " + path.relative(ROOT, file) + " ===");
  const r = spawnSync(process.execPath, [file], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) {
    failed += 1;
    console.error("[FAIL] " + path.relative(ROOT, file) + " exit=" + r.status);
  }
}
console.log("\nQA 回归：" + (files.length - failed) + " / " + files.length + " 个脚本通过");
if (failed) process.exit(1);
