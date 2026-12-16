// 全局“哪些能交给核显、哪些不能”审计。
//
// 不是把每个函数都硬塞进 GPU：只有像素级、数据并行、传输成本可控的活
// 才应离屏。这个工具扫全部 JS 模块，列出像素 API、循环/排序和归属，
// 并把“像素 API 出现在 GPU 适配层之外”直接判失败，防止以后又加一条
// CPU 像素路径却没被测试发现。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const OUT = process.argv[2] || path.join(ROOT, "perf", "gpu-audit-25.0.json");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const walk = (dir, base = "") => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const rel = base ? base + "/" + e.name : e.name;
  return e.isDirectory() ? walk(path.join(dir, e.name), rel) : [rel];
});
const files = walk(SRC).filter((f) => f.endsWith(".js")).sort();
const pyRoot = path.join(ROOT, "python");
const pyFiles = fs.existsSync(pyRoot) ? walk(pyRoot).filter((f) => f.endsWith(".py")).sort() : [];
const PY_IMAGE = /PIL|Pillow|numpy|cv2|opencv|pyopencl|cupy|torch|imageio|skimage/;

// 这些是真正的逐像素/图像 API。页面 DOM、SSE、排序都不该在这里。
const PIXEL = /getImageData|putImageData|drawImage|toDataURL|toBlob|createImageBitmap|texImage2D|readPixels/;
const LOOP = /\bfor\s*\(|\bwhile\s*\(|\.reduce\s*\(|\.sort\s*\(/;
const GPU_FILE = /screen\.vision\/impl\/gpu\.js$/;
const VISION = /screen\.vision\/impl\/vision\.js$/;
const UI_GPU = /ui\.gpu\/impl\/gpu\.js$/;

const cls = (rel, text) => {
  if (GPU_FILE.test(rel)) return "webgl-pixel";
  if (UI_GPU.test(rel)) return "compositor";
  if (VISION.test(rel)) return "gpu-delegating-image";
  if (/browser\.page|ui\.shell|ui\.settings|ui\.stream|ui\.gpu/.test(rel)) return "cpu-dom-text";
  if (/net\.fetch|transport|relay|model\.catalog|agent|context|contracts|intent|tool\./.test(rel)) return "cpu-network-protocol";
  if (/kernel/.test(rel)) return "cpu-kernel";
  return "cpu-other";
};

const rows = [];
const fails = [];
const pythonImage = [];
for (const rel of pyFiles) {
  const text = fs.readFileSync(path.join(pyRoot, rel), "utf8");
  if (PY_IMAGE.test(text)) {
    pythonImage.push({ file: "python/" + rel, apis: (text.match(PY_IMAGE) || []) });
    fails.push({ file: "python/" + rel, why: "Python 运行时出现图像库，需确认是否该走 GPU 或只是测试数据" });
  }
}
for (const rel of files) {
  const text = fs.readFileSync(path.join(SRC, rel), "utf8");
  const row = {
    file: rel,
    class: cls(rel, text),
    pixelApis: (text.match(PIXEL) || []).length,
    loopsOrSorts: (text.match(LOOP) || []).length,
    bytes: Buffer.byteLength(text),
  };
  rows.push(row);
  if (row.pixelApis && !GPU_FILE.test(rel)) fails.push({ file: rel, why: "像素 API 出现在 WebGL 适配层之外" });
}

const gpu = fs.readFileSync(path.join(SRC, "services/screen.vision/impl/gpu.js"), "utf8");
const vision = fs.readFileSync(path.join(SRC, "services/screen.vision/impl/vision.js"), "utf8");
if (!/getContext\("webgl"/.test(gpu)) fails.push({ file: "screen.vision/impl/gpu.js", why: "没有 WebGL 上下文" });
if (!/gl\.finish\(\)/.test(gpu)) fails.push({ file: "screen.vision/impl/gpu.js", why: "没有同步点，无法确认 GPU 完成" });
if (!/gpu\.image\(image,\s*\{\s*maxWidth:\s*OCR_MAX_W/.test(vision)) fails.push({ file: "screen.vision/impl/vision.js", why: "OCR 没走 GPU 预处理" });
if (!/gpu\.image\(image,\s*\{\s*maxWidth:\s*VISION_MAX_W/.test(vision)) fails.push({ file: "screen.vision/impl/vision.js", why: "视觉送图没走 GPU 限宽" });

const offloaded = rows.filter((r) => r.class === "webgl-pixel" || r.class === "compositor" || r.class === "gpu-delegating-image");
const counts = rows.reduce((a, r) => { a[r.class] = (a[r.class] || 0) + 1; return a; }, {});
const out = {
  version: pkg.version,
  at: new Date().toISOString(),
  scope: "src/**/*.js + python/**/*.py；含全部 22 个 JS 运行时盒、入口/页面脚本与本机 OCR 运行时",
  files: rows.length,
  pythonFiles: pyFiles.length,
  pythonImageApis: pythonImage,
  classes: counts,
  offloaded,
  fails,
  rule: "只有像素级数据并行进 WebGL；DOM/网络/SSE/排序/协议留在 CPU。像素 API 一旦出现在适配层之外，或 Python 运行时出现未确认的图像库，审计失败。",
  note: "WebGL 只是 API；是否真的落在 HD610 上要看运行时 renderer。软件 SwiftShader/llvmpipe 会标 hardware=false，不能算核显证据。",
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ files: out.files, classes: counts, fails: fails.length, out: path.relative(ROOT, OUT) }, null, 2));
if (fails.length) process.exitCode = 1;
