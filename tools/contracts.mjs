import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/quality.json"), "utf8"));
const fails = [];
const rows = [];
const executed = new Map();

// 契约不是只 grep 测试名称：每个 test 脚本都要真实跑一遍并返回 0，
// 同一文件只跑一次，避免 13 条契约重复启动进程。
function runTest(rel, full) {
  if (executed.has(rel)) return executed.get(rel);
  let result;
  try {
    execFileSync(process.execPath, [full], { cwd: ROOT, encoding: "utf8", stdio: "pipe", timeout: 180000 });
    result = { ok: true };
  } catch (e) {
    const tail = String((e && (e.stderr || e.stdout)) || (e && e.message) || e).trim().split("\n").slice(-4).join(" | ");
    result = { ok: false, detail: "测试脚本运行失败：" + tail.slice(0, 400) };
  }
  executed.set(rel, result);
  return result;
}

for (const c of spec.contracts) {
  const source = path.join(ROOT, c.source);
  const testFile = path.join(ROOT, c.test);
  const sourceText = fs.existsSync(source) ? fs.readFileSync(source, "utf8") : "";
  const testText = fs.existsSync(testFile) ? fs.readFileSync(testFile, "utf8") : "";
  const checks = [];
  if (!fs.existsSync(source)) checks.push("source 不存在");
  else if (!sourceText.includes(c.sourceIncludes)) checks.push("source 缺少标记: " + c.sourceIncludes);
  if (!fs.existsSync(testFile)) checks.push("test 文件不存在");
  else {
    if (!testText.includes(c.testName)) checks.push("找不到测试: " + c.testName);
    const run = runTest(c.test, testFile);
    if (!run.ok) checks.push(run.detail);
  }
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
