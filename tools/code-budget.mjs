import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, ext, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, ext, out);
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}

function count(file) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split("\n");
  let active = 0, blank = 0, comment = 0, block = false;
  for (const line of lines) {
    const s = line.trim();
    if (!s) { blank += 1; continue; }
    if (block) { comment += 1; if (s.includes("*/")) block = false; continue; }
    if (s.startsWith("//")) { comment += 1; continue; }
    if (s.startsWith("/*")) { comment += 1; if (!s.includes("*/")) block = true; continue; }
    active += 1;
  }
  return { total: lines.length, active, blank, comment, bytes: fs.statSync(file).size };
}

const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const base = JSON.parse(fs.readFileSync(path.join(ROOT, `perf/baseline-${PKG.version}.json`), "utf8"));
const files = walk(path.join(ROOT, "src"), ".js");
const rows = files.map((f) => ({ file: path.relative(ROOT, f), ...count(f) }));
const current = {
  files: rows.length,
  totalLines: rows.reduce((n, r) => n + r.total, 0),
  activeLines: rows.reduce((n, r) => n + r.active, 0),
  blankLines: rows.reduce((n, r) => n + r.blank, 0),
  commentLines: rows.reduce((n, r) => n + r.comment, 0),
  sourceBytes: rows.reduce((n, r) => n + r.bytes, 0),
};

const byModule = {};
for (const r of rows) {
  const m = r.file.match(/^src\/services\/([^/]+)/);
  const key = m ? m[1] : "_shared";
  byModule[key] ||= { files: 0, activeLines: 0, bytes: 0 };
  byModule[key].files += 1;
  byModule[key].activeLines += r.active;
  byModule[key].bytes += r.bytes;
}
const topModules = Object.entries(byModule)
  .sort((a, b) => b[1].activeLines - a[1].activeLines)
  .slice(0, 10)
  .map(([name, v]) => ({ name, ...v }));
const topFiles = rows
  .sort((a, b) => b.active - a.active)
  .slice(0, 10)
  .map((r) => ({ file: r.file, active: r.active, bytes: r.bytes }));

const halfTarget = Math.floor(base.source.activeLines / 2);
const gap = current.activeLines - halfTarget;
const bundles = base.bundles;
const distFiles = walk(path.join(ROOT, "dist"), "", []);
const distNow = distFiles.reduce((n, f) => n + fs.statSync(f).size, 0);

const out = {
  version: PKG.version,
  generatedAt: new Date().toISOString(),
  baseline: {
    version: base.version,
    files: base.source.files,
    activeLines: base.source.activeLines,
    sourceBytes: base.source.sourceBytes,
    distBytes: bundles.distBytes,
    bgBytes: bundles.bg,
    appBytes: bundles.app,
  },
  current: {
    ...current,
    distBytes: distNow,
  },
  delta: {
    files: current.files - base.source.files,
    activeLines: current.activeLines - base.source.activeLines,
    sourceBytes: current.sourceBytes - base.source.sourceBytes,
    distBytes: distNow - bundles.distBytes,
  },
  halfTarget: {
    activeLines: halfTarget,
    gapActiveLines: gap,
    gapPercentOfBaseline: +((gap / base.source.activeLines) * 100).toFixed(2),
  },
  topModules,
  topFiles,
  verdict: {
    achieved: current.activeLines <= halfTarget,
    reason: "25.0 只做服务化重构，没有删功能；当前 20 个运行时服务全部入口可达，无死代码契约通过。活跃代码减半需要删掉仍被入口/测试保护的实现，等于改变功能或模块边界；没有把它伪装成“删注释/删空行”。",
    honestAlternative: "先保留 25.0 的质量证据，把删半作为单独的大版本，逐服务做“入口迁移 + 差分测试 + 行为等价证明”，否则不承诺减半。",
  },
  note: "活跃行口径与 baseline.mjs 一致：去掉空白和整行注释；不算 dist 压缩版。",
};
const dest = process.argv[2] || `perf/code-budget-${PKG.version}.json`;
fs.mkdirSync(path.dirname(path.resolve(ROOT, dest)), { recursive: true });
fs.writeFileSync(path.resolve(ROOT, dest), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
