// 服务清单一致性：不依赖任何测试框架，纯读文件比对。
// 查三件事：service.json 与 package.json 版本同步、requires 指向的服务真实存在、index.js 真的导出了 manifest。
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SVC = path.join(ROOT, "src/services");
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).version;

export function checkServiceManifest() {
  const problems = [];
  const dirs = fs.readdirSync(SVC, { withFileTypes: true }).filter((d) => d.isDirectory());
  const ids = new Set();

  for (const d of dirs) {
    const specPath = path.join(SVC, d.name, "service.json");
    if (!fs.existsSync(specPath)) { problems.push(`${d.name}: 缺 service.json`); continue; }
    let spec;
    try { spec = JSON.parse(fs.readFileSync(specPath, "utf8")); }
    catch (e) { problems.push(`${d.name}/service.json: JSON 解析失败 ${e.message}`); continue; }
    if (spec.id !== d.name) problems.push(`${d.name}: service.json 的 id 是 "${spec.id}"，与目录名不符`);
    ids.add(spec.id || d.name);
  }

  // requires 必须指向真实存在的服务
  for (const d of dirs) {
    const specPath = path.join(SVC, d.name, "service.json");
    if (!fs.existsSync(specPath)) continue;
    const spec = JSON.parse(fs.readFileSync(specPath, "utf8"));
    for (const dep of spec.requires || []) {
      if (!ids.has(dep)) problems.push(`${d.name}: requires 里的 "${dep}" 不存在`);
    }
    for (const dep of Object.keys(spec.grants || {})) {
      if (!ids.has(dep)) problems.push(`${d.name}: grants 里的 "${dep}" 不存在`);
    }
  }

  // index.js 必须导出 manifest
  for (const d of dirs) {
    const idx = path.join(SVC, d.name, "index.js");
    if (!fs.existsSync(idx)) { problems.push(`${d.name}: 缺 index.js`); continue; }
    const code = fs.readFileSync(idx, "utf8");
    if (!/export\s*\{[^}]*\bmanifest\b/.test(code) && !/export\s+const\s+manifest/.test(code)) {
      problems.push(`${d.name}/index.js: 没有导出 manifest`);
    }
  }

  // 契约版本必须与包版本一致
  for (const d of dirs) {
    const p = path.join(SVC, d.name, "service.json");
    if (!fs.existsSync(p)) continue;
    const spec = JSON.parse(fs.readFileSync(p, "utf8"));
    if (spec.version && spec.version !== PKG_VERSION) {
      problems.push(`${d.name}: service.json 版本 ${spec.version} ≠ 包版本 ${PKG_VERSION}`);
    }
  }

  return { total: dirs.length, problems };
}

if (process.argv[1] && process.argv[1].endsWith("service-manifest.mjs")) {
  const r = checkServiceManifest();
  console.log(`服务 ${r.total} 个，问题 ${r.problems.length} 条`);
  for (const p of r.problems) console.log("  ✗ " + p);
  process.exit(r.problems.length ? 1 : 0);
}
