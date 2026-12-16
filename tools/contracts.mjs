import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/quality.json"), "utf8"));
const fails = [];
const rows = [];

for (const c of spec.contracts) {
  const source = path.join(ROOT, c.source);
  const testFile = path.join(ROOT, c.test);
  const sourceText = fs.existsSync(source) ? fs.readFileSync(source, "utf8") : "";
  const testText = fs.existsSync(testFile) ? fs.readFileSync(testFile, "utf8") : "";
  const checks = [];
  if (!fs.existsSync(source)) checks.push("source 不存在");
  else if (!sourceText.includes(c.sourceIncludes)) checks.push("source 缺少标记: " + c.sourceIncludes);
  if (!fs.existsSync(testFile)) checks.push("test 文件不存在");
  else if (!testText.includes(c.testName)) checks.push("找不到测试: " + c.testName);
  const ok = checks.length === 0;
  if (!ok) fails.push(c.id + " · " + checks.join("；"));
  rows.push({ id: c.id, class: c.class, owner: c.source, evidence: c.evidence, ok, checks });
}

const out = { version: pkg.version, checkedAt: new Date().toISOString(), total: rows.length, passed: rows.filter((r) => r.ok).length, fails, contracts: rows };
const dest = process.argv[2];
if (dest) {
  const p = path.resolve(ROOT, dest);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(out, null, 2) + "\n");
}
console.log(JSON.stringify({ version: out.version, total: out.total, passed: out.passed, fails: out.fails }, null, 2));
if (fails.length) process.exit(1);
