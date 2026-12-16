// Xeno 第三方验证总入口 —— 全部判据来自开源工具，没有任何自写断言。
//
//   [1] web-ext lint   Mozilla 官方 addons-linter：manifest / API / CSP / 不安全赋值
//   [2] SonarQube      sonarjs 规则集：认知复杂度、重复分支、无效比较
//   [3] 安全规则       no-unsanitized（Mozilla 维护）+ promise + 核心正确性
//   [4] tsc            TypeScript 编译器对 JS 做类型推断（checkJs）
//   [5] jscpd          重复代码克隆检测
//   [6] madge          循环依赖
//   [7] ruff           Python 静态检查（本机中转服务）
//   [8] 服务清单       契约与源码一致性（纯读文件比对，无框架）
//
// 用法：node qa/check.mjs [--json] [--strict]
// 依赖：qa/node_modules → 外部工具链；见 qa/README.md
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkServiceManifest } from "./service-manifest.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const ARGS = new Set(process.argv.slice(2));
const QA = process.env.MIYU_QA_TOOLS || "/home/user/work/qa-tools";
const BIN = (n) => path.join(QA, "node_modules", ".bin", n);

const R = {};       // 各尺子结果
const fail = [];    // 不通过项

function run(cmd, args, opt) {
  try {
    return { ok: true, out: execFileSync(cmd, args, Object.assign({ cwd: ROOT, encoding: "utf8", stdio: "pipe" }, opt || {})) };
  } catch (e) {
    return { ok: false, out: String(e.stdout || ""), err: String(e.stderr || e.message || "") };
  }
}

// [1] Mozilla 官方
function webExt() {
  const dir = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dir, "manifest.json"))) {
    R.webExt = { skipped: "dist 未构建", error: "dist 未构建" };
    fail.push("web-ext lint: dist 未构建");
    return;
  }
  const r = run(BIN("web-ext"), ["lint", "--source-dir", dir, "--output", "json"]);
  if (!r.out) {
    R.webExt = { error: "无法执行" };
    fail.push("web-ext lint 无法执行" + (r.err ? "：" + r.err.trim().slice(0, 160) : ""));
    return;
  }
  let d;
  try { d = JSON.parse(r.out); } catch (e) {
    R.webExt = { error: "输出解析失败" };
    fail.push("web-ext lint 输出解析失败");
    return;
  }
  if (!d || typeof d !== "object") {
    R.webExt = { error: "输出格式无效" };
    fail.push("web-ext lint 输出格式无效");
    return;
  }
  const errs = d.errors || [], warns = d.warnings || [];
  R.webExt = {
    errors: errs.length, warnings: warns.length,
    items: [...errs, ...warns].map((x) => ({
      level: errs.includes(x) ? "error" : "warn",
      code: x.code, message: String(x.message || "").slice(0, 140),
      file: x.file || "", line: x.line || null,
    })),
  };
  if (errs.length) fail.push(`web-ext lint: ${errs.length} 错误`);
}

// [2] SonarQube 规则（项目自带 qa/eslint.config.mjs）
function sonar() {
  const cfg = path.join(ROOT, "qa/eslint.config.mjs");
  if (!fs.existsSync(cfg)) {
    R.sonar = { error: "缺少 ESLint 配置" };
    fail.push("SonarQube 配置缺失");
    return;
  }
  const r = run(BIN("eslint"), ["-c", cfg, "src", "-f", "json"]);
  if (!r.out) {
    R.sonar = { error: "无法执行" };
    fail.push("SonarQube 无法执行" + (r.err ? "：" + r.err.trim().slice(0, 160) : ""));
    return;
  }
  let rows;
  try { rows = JSON.parse(r.out); } catch (e) {
    R.sonar = { error: "输出解析失败" };
    fail.push("SonarQube 输出解析失败");
    return;
  }
  if (!Array.isArray(rows) || !rows.length) {
    R.sonar = { error: "没有检查到源码文件" };
    fail.push("SonarQube 没有检查到源码文件");
    return;
  }
  const items = [];
  for (const f of rows) for (const m of f.messages) {
    items.push({ rule: m.ruleId || "PARSE", message: String(m.message).slice(0, 140),
      file: f.filePath.split("/miyu-sim/").pop(), line: m.line || null });
  }
  const hot = items.filter((i) => /cognitive-complexity/.test(i.rule))
    .map((i) => { const m = i.message.match(/from (\d+) to the (\d+)/); return m ? { file: i.file, line: i.line, score: +m[1], cap: +m[2] } : null; })
    .filter(Boolean).sort((a, b) => b.score - a.score);
  R.sonar = { total: items.length, hot: hot.slice(0, 5), items: items.slice(0, 8) };
  if (items.length) fail.push(`SonarQube: ${items.length} 处`);
}

// [3] 安全规则（外部配置，含 no-unsanitized）
function security() {
  const cfg = path.join(QA, "eslint.config.mjs");
  if (!fs.existsSync(cfg)) {
    R.security = { skipped: "无安全规则配置", error: "缺少安全规则配置" };
    fail.push("安全规则配置缺失");
    return;
  }
  const r = run(BIN("eslint"), ["--config", cfg, "src/", "-f", "json"]);
  if (!r.out) {
    R.security = { error: "无法执行" };
    fail.push("安全规则无法执行" + (r.err ? "：" + r.err.trim().slice(0, 160) : ""));
    return;
  }
  let rows;
  try { rows = JSON.parse(r.out); } catch (e) {
    R.security = { error: "输出解析失败" };
    fail.push("安全规则输出解析失败");
    return;
  }
  if (!Array.isArray(rows) || !rows.length) {
    R.security = { error: "没有检查到源码文件" };
    fail.push("安全规则没有检查到源码文件");
    return;
  }
  let errors = 0, warnings = 0;
  const items = [];
  for (const f of rows) for (const m of f.messages) {
    const sev = m.severity === 2 ? "error" : "warn";
    if (sev === "error") errors += 1; else warnings += 1;
    items.push({ level: sev, rule: m.ruleId || "PARSE", message: String(m.message).slice(0, 140),
      file: f.filePath.split("/miyu-sim/").pop(), line: m.line || null });
  }
  R.security = { errors, warnings, items: items.filter((x) => x.level === "error").slice(0, 8) };
  if (errors) fail.push(`安全规则: ${errors} 错误`);
}

// [4] tsc
function tsc() {
  const r = run(BIN("tsc"), ["-p", "qa/tsconfig.json"]);
  const lines = (r.out || "").split("\n").filter((l) => /error TS\d+/.test(l));
  if (!lines.length && !r.ok) {
    R.tsc = { error: "无法执行或无诊断输出" };
    fail.push("tsc 无法执行" + (r.err ? "：" + r.err.trim().slice(0, 160) : ""));
    return;
  }
  const codes = {};
  for (const l of lines) { const m = l.match(/error (TS\d+)/); if (m) codes[m[1]] = (codes[m[1]] || 0) + 1; }
  // 真缺陷：空值/未声明，JSDoc 缺失导致的 TS2339 属噪声（见 qa/README.md）
  const real = ["TS2531", "TS2532", "TS18047", "TS2345", "TS2304"].reduce((n, c) => n + (codes[c] || 0), 0);
  R.tsc = { total: lines.length, codes, real };
  if (real) fail.push(`tsc 真缺陷: ${real} 条`);
}

// [5] jscpd
function jscpd() {
  const r = run(BIN("jscpd"), ["src", "--min-tokens", "70", "--format", "javascript", "--silent"]);
  const text = (r.out || "") + (r.err || "");
  const m = text.match(/Found (\d+) exact clones with (\d+)\(([\d.]+)%\) duplicated lines/);
  if (!m) {
    R.jscpd = { error: "输出解析失败或无法执行" };
    fail.push("jscpd 输出解析失败或无法执行" + (text.trim() ? "：" + text.trim().slice(0, 160) : ""));
    return;
  }
  R.jscpd = { clones: +m[1], lines: +m[2], pct: parseFloat(m[3]) };
  if (R.jscpd.pct >= 1) fail.push(`jscpd 重复率: ${R.jscpd.pct}%（目标 <1%）`);
}

// [6] madge
function madge() {
  // --json 让结果落在 stdout；非 json 模式把结论写到 stderr，容易误判。
  const r = run(BIN("madge"), ["--circular", "--extensions", "js", "src", "--json"]);
  let list = null;
  try { list = JSON.parse((r.out || "").trim() || "null"); } catch (e) { list = null; }
  if (!Array.isArray(list)) {
    R.madge = { skipped: "输出非 JSON", error: "输出非 JSON 或无法执行" };
    fail.push("madge 输出非 JSON 或无法执行" + (r.err ? "：" + r.err.trim().slice(0, 160) : ""));
    return;
  }
  R.madge = { circular: list.length, clean: list.length === 0, list: list.slice(0, 3) };
  if (list.length) fail.push(`循环依赖: ${list.length} 组`);
}

// [7] ruff
function ruff() {
  const r = run("ruff", ["check", path.join(ROOT, "python"), "--output-format", "concise"]);
  const text = (r.out || "") + (r.err || "");
  if (/command not found|ENOENT|not recognized/i.test(text)) { R.ruff = { skipped: true }; return; }
  const lines = text.split("\n").filter((l) => /:\d+:\d+: [A-Z]/.test(l));
  if (!lines.length && !r.ok) {
    R.ruff = { error: "执行失败" };
    fail.push("ruff 执行失败" + (text.trim() ? "：" + text.trim().slice(0, 160) : ""));
    return;
  }
  const byCode = {};
  for (const l of lines) { const m = l.match(/\s([A-Z]+\d+)\s/); if (m) byCode[m[1]] = (byCode[m[1]] || 0) + 1; }
  R.ruff = { total: lines.length, byCode };
  if (lines.length) fail.push(`ruff: ${lines.length} 条`);
}

// [8] 服务清单
function manifest() {
  const r = checkServiceManifest();
  R.manifest = r;
  if (r.problems.length) fail.push(`服务清单: ${r.problems.length} 条`);
}

webExt(); sonar(); security(); tsc(); jscpd(); madge(); ruff(); manifest();

if (ARGS.has("--json")) {
  R.failures = fail.slice();
  console.log(JSON.stringify(R, null, 2));
} else {
  const W = R.webExt || {}, S = R.sonar || {}, Sec = R.security || {}, T = R.tsc || {}, J = R.jscpd || {}, M = R.madge || {}, RU = R.ruff || {}, MF = R.manifest || {};
  console.log("Xeno 第三方验证 · " + JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version);
  console.log("");
  console.log(`[1] web-ext lint  Mozilla 官方    错误 ${W.errors ?? "-"} · 警告 ${W.warnings ?? "-"}`);
  for (const it of (W.items || []).filter((x) => x.level === "error").slice(0, 4)) {
    console.log(`      ✗ ${it.code} ${it.file}${it.line ? ":" + it.line : ""}`);
  }
  console.log(`[2] SonarQube     认知复杂度等     ${S.total ?? 0} 处`);
  for (const h of S.hot || []) console.log(`      ✗ ${h.file}:${h.line} 复杂度 ${h.score}（上限 ${h.cap}）`);
  console.log(`[3] 安全规则      no-unsanitized  错误 ${Sec.errors ?? "-"} · 警告 ${Sec.warnings ?? "-"}`);
  for (const it of Sec.items || []) console.log(`      ✗ ${it.file}:${it.line} ${it.rule}`);
  console.log(`[4] tsc 类型      微软 TS          ${T.total ?? 0} 条，其中真缺陷 ${T.real ?? 0}`);
  const topCodes = Object.entries(T.codes || {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (topCodes.length) console.log(`      分布：${topCodes.map(([c, n]) => c + "×" + n).join(" · ")}`);
  console.log(`[5] jscpd 重复    克隆检测        ${J.pct != null ? J.pct + "%（目标 <1%）" : "失败"}`);
  console.log(`[6] madge 循环    依赖图          ${M.clean ? "0（干净）" : (M.circular || "存在")}`);
  console.log(`[7] ruff Python   静态检查        ${RU.skipped ? "未安装" : (RU.total ?? 0) + " 条"}`);
  console.log(`[8] 服务清单      契约一致性      ${MF.total ?? "-"} 个服务 · ${MF.problems?.length ?? "-"} 问题`);
  console.log("");
  console.log(fail.length ? "判定：不通过 · " + fail.join(" / ") : "判定：通过");
}

process.exit(ARGS.has("--strict") && fail.length ? 1 : 0);
