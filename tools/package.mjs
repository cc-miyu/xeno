import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.resolve(process.env.MIYU_OUT || path.join(ROOT, ".."));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const PY = "python3";

const sha = (file) => {
  const h = createHash("sha256");
  h.update(fs.readFileSync(file));
  return h.digest("hex");
};

const SKIP_BUILD = process.env.MIYU_SKIP_BUILD === "1";
// 输出目录可能是一个全新的版本目录；以前这里不建目录，zip 直接报
// FileNotFoundError，换新版本号打包就炸一次。
fs.mkdirSync(OUT, { recursive: true });
if (!SKIP_BUILD) execFileSync("node", [path.join(ROOT, "tools/build.mjs")], { stdio: "inherit" });

const xpi = path.join(OUT, "miyu-sidebar-" + pkg.version + ".xpi");
if (fs.existsSync(xpi)) fs.unlinkSync(xpi);
execFileSync(PY, [path.join(ROOT, "tools/archive.py"), "xpi", path.join(ROOT, "dist"), xpi]);
console.log("  ✓ xpi " + path.basename(xpi) + " " + (fs.statSync(xpi).size / 1024).toFixed(1) + "KB");

const runtime = path.join(OUT, "miyu-runtime-" + pkg.version + ".tar.gz");
if (fs.existsSync(runtime)) fs.unlinkSync(runtime);
execFileSync(PY, [path.join(ROOT, "tools/archive.py"), "runtime", ROOT, runtime]);
console.log("  ✓ runtime " + path.basename(runtime) + " " + (fs.statSync(runtime).size / 1024).toFixed(1) + "KB");

const source = path.join(OUT, "miyu-" + pkg.version + "-src.tar.gz");
if (fs.existsSync(source)) fs.unlinkSync(source);
execFileSync(PY, [path.join(ROOT, "tools/archive.py"), "source", ROOT, source]);
{
  const entries = execFileSync("tar", ["-tzf", source], { encoding: "utf8" }).trim().split("\n");
  const banned = entries.filter((e) => /(^|\/)(history|dist|node_modules|__pycache__)(\/|$)/.test(e)
    || /^miyu-.*\/RELEASE-25\.0\.0\.md$/.test(e)
    || /^miyu-.*\/EVIDENCE-25\.0\.0\.md$/.test(e)
    || /^miyu-.*\/perf\/.*-25\.0\.0\.json$/.test(e));
  if (banned.length) throw new Error("源码包混入旧产物：" + banned.slice(0, 8).join(", "));
  const rootEntries = entries.filter((e) => e.split("/").length <= 2 && !e.endsWith("/"));
  if (!rootEntries.every((e) => e.startsWith("miyu-" + pkg.version + "/"))) throw new Error("源码包根目录前缀不对");
}
console.log("  ✓ source " + path.basename(source) + " " + (fs.statSync(source).size / 1024).toFixed(1) + "KB");

const shas = { xpi: sha(xpi), runtime: sha(runtime), source: sha(source) };
const rel = {
  version: pkg.version,
  xpi: { file: path.basename(xpi), bytes: fs.statSync(xpi).size, sha: shas.xpi },
  runtime: { file: path.basename(runtime), bytes: fs.statSync(runtime).size, sha: shas.runtime },
  source: { file: path.basename(source), bytes: fs.statSync(source).size, sha: shas.source },
};

const ENV = {
  RUNTIME_URL: process.env.MIYU_RUNTIME_URL || "",
  RUNTIME_SHA: process.env.MIYU_RUNTIME_SHA || shas.runtime,
  XPI_URL: process.env.MIYU_XPI_URL || "",
  XPI_SHA: process.env.MIYU_XPI_SHA || shas.xpi,
};

const renderInstaller = (template) => fs.readFileSync(path.join(ROOT, template), "utf8")
  .replaceAll("{{VERSION}}", pkg.version)
  .replaceAll("{{RUNTIME_URL}}", ENV.RUNTIME_URL)
  .replaceAll("{{RUNTIME_SHA}}", ENV.RUNTIME_SHA)
  .replaceAll("{{XPI_URL}}", ENV.XPI_URL)
  .replaceAll("{{XPI_SHA}}", ENV.XPI_SHA);

function writeInstaller(template, name, ext) {
  const target = path.join(OUT, name + ext);
  const text = renderInstaller(template);
  if (!text.includes('"' + pkg.version + '"') || text.includes("{{")) {
    throw new Error(name + ext + " 版本替换不完整");
  }
  fs.writeFileSync(target, text);
  if (ext === ".py") execFileSync(PY, ["-m", "py_compile", target], { stdio: "pipe" });
  const versioned = path.join(OUT, name + "-" + pkg.version + ext);
  fs.copyFileSync(target, versioned);
  console.log("  ✓ " + path.basename(versioned) + " " + (fs.statSync(versioned).size / 1024).toFixed(1) + "KB");
}

if (ENV.RUNTIME_URL && ENV.XPI_URL) {
  writeInstaller("python/install-template.py", "install", ".py");
  writeInstaller("python/upgrade-template.py", "upgrade", ".py");
  writeInstaller("python/install-template.fish", "install", ".fish");
  writeInstaller("python/upgrade-template.fish", "upgrade", ".fish");
} else {
  console.log("  ! 未提供完整下载地址：保留现有安装/升级脚本，不生成空 URL 版本");
}
console.log("RELEASE " + JSON.stringify(rel));
