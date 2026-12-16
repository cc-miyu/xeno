// 版本号只准在这里改。
//
// 原因：以前用 `grep -rl 27.0.6 | sed s/27.0.6/27.0.7/` 全仓替换，
// 而 `127.0.0.1` 的字符序列里正好含 `27.0.0`，于是每升一版本机地址就跟着
// 涨一段，一路涨到 `127.0.8.1`，把整条本机中继链路改坏。
//
// 这里改成白名单 + 锚定：只碰明确的版本戳位置，任何 IP、端口、随机数字都
// 不会被波及。新增版本戳请往 TARGETS 里加，不要回头用 sed。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VER = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(VER || "")) {
  console.error("用法: node tools/bump.mjs <major.minor.patch>");
  process.exit(2);
}

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const read = (p) => fs.readFileSync(p, "utf8");
const write = (p, s) => fs.writeFileSync(p, s);
const rel = (p) => path.relative(ROOT, p);
const changed = [];

// 1) package.json 的 version 字段（结构化，不碰文件里其它数字）
const pkgPath = path.join(ROOT, "package.json");
const pkg = readJson(pkgPath);
if (pkg.version !== VER) {
  pkg.version = VER;
  write(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  changed.push(rel(pkgPath) + " · version");
}

// 2) 全部 service.json / contracts.json 的 version 字段
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", "dist", "history", ".git"].includes(e.name)) continue;
      walk(p, out);
    } else if (e.name === "service.json" || e.name === "contracts.json") out.push(p);
  }
  return out;
};
for (const root of ["src", "tools/services", "python/miyu/services"]) {
  for (const p of walk(path.join(ROOT, root))) {
  const j = readJson(p);
  if (j.version !== VER) {
    j.version = VER;
    write(p, JSON.stringify(j, null, 2) + "\n");
      changed.push(rel(p) + " · version");
    }
  }
}

// 3) 根文档的标题行：只认行首 `# Xeno 1.2.3` 这种锚定位置
const DOCS = ["README.md", "ARCHITECTURE.md", "QUALITY.md", "BENCHMARKS.md", "MICROKERNEL.md"];
for (const name of DOCS) {
  const p = path.join(ROOT, name);
  if (!fs.existsSync(p)) continue;
  const s = read(p);
  const next = s.replace(/^(#\s+(?:Xeno|Miyu)\s+)\d+\.\d+\.\d+/m, `$1${VER}`);
  if (next !== s) {
    write(p, next);
    changed.push(name + " · 标题戳");
  }
}

// 4) bench / perf 的 VERSION 常量：只认 `VERSION = "1.2.3"` 这种赋值
for (const dir of ["bench", "perf"]) {
  const d = path.join(ROOT, dir);
  if (!fs.existsSync(d)) continue;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".mjs")) continue;
    const p = path.join(d, e.name);
    const s = read(p);
    const next = s.replace(/((?:const|let)\s+VERSION\s*=\s*")\d+\.\d+\.\d+(")/, `$1${VER}$2`);
    if (next !== s) {
      write(p, next);
      changed.push(`${dir}/${e.name} · VERSION`);
    }
  }
}

// 5) 自检：替换完不许出现任何非 127.0.0.1 的环回字面量
const bad = [];
const scan = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", "dist", "history", ".git"].includes(e.name)) continue;
      scan(p);
    } else if (/\.(js|mjs|py|json|css|html|fish)$/.test(e.name) || (e.name.endsWith(".md") && !/^(RELEASE|EVIDENCE)-/.test(e.name))) {
      const lines = read(p).split("\n");
      for (const line of lines) {
        const t = line.trim();
        if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*") || t.startsWith("#")) continue;
        if (line.includes("\\d")) continue; // 跳过写正则的行，避免把规则本身当字面量
        if (/127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/.test(line.replace(/127\.0\.0\.1/g, ""))) {
          bad.push(rel(p));
          break;
        }
      }
    }
  }
};
scan(ROOT);
if (bad.length) {
  console.error("✗ 发现被污染的环回地址：" + bad.join(", "));
  process.exit(1);
}

// 5) 零散的版本戳：契约账本标题、展厅页脚、bench 的模块 provider 版本、lock 文件。
//    这些原先靠人肉改，漏一处门禁就红一次——统一收进这里。
const patch = (file, fn) => {
  const q = path.join(ROOT, file);
  if (!fs.existsSync(q)) return;
  const a = read(q), b = fn(a);
  if (a !== b) { write(q, b); changed.push(file + " · 版本戳"); }
};
patch("contracts/quality.json", (t) => t.replace(/("title":\s*")\d+\.\d+\.\d+/g, `$1${VER}`));
patch("extension/motion.html", (t) => t.replace(/(装\s+)\d+\.\d+\.\d+/g, `$1${VER}`));
patch("bench/host.bench.mjs", (t) => t.replace(/(version:\s*")\d+\.\d+\.\d+/g, `$1${VER}`));
for (const f of ["perf/profile.bench.mjs", "perf/paint.bench.mjs", "perf/ui.bench.mjs", "perf/cache.bench.mjs"]) {
  patch(f, (t) => t.replace(/'\d+\.\d+\.\d+'/g, `'${VER}'`).replace(/"\d+\.\d+\.\d+"/g, `"${VER}"`));
}
patch("python/miyu/__init__.py", (t) => t.replace(/(__version__\s*=\s*")[^"]+(")/, `$1${VER}$2`));
patch("python/pyproject.toml", (t) => t.replace(/(version\s*=\s*")\d+\.\d+\.\d+/g, `$1${VER}`));
patch("package-lock.json", (t) => {
  const j = JSON.parse(t);
  j.version = VER;
  if (j.packages && j.packages[""]) j.packages[""].version = VER;
  return JSON.stringify(j, null, 2) + "\n";
});

console.log(`✓ 版本戳 → ${VER}，改了 ${changed.length} 处`);
for (const c of changed) console.log("  · " + c);
