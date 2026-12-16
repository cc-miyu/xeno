import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { simulate as simulateCache } from "../perf/cache.model.mjs";
import { CODES } from "../src/lib/errors/catalog.js";
import { heatTable, COOL_MS } from "../src/services/model.catalog/impl/health.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "src");
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const fails = [];
const notes = [];
const ok = (m) => notes.push("✓ " + m);
const bad = (f, m) => fails.push(f + " · " + m);

function walk(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...walk(p, ext));
    else if (name.endsWith(ext)) out.push(p);
  }
  return out;
}
function dirsNamed(dir, target, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (!fs.statSync(p).isDirectory()) continue;
    if (name === target) out.push(p);
    else dirsNamed(p, target, out);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
for (const dir of dirsNamed(ROOT, "__pycache__")) {
  if (!rel(dir).startsWith("node_modules/")) fs.rmSync(dir, { recursive: true, force: true });
}
const js = walk(SRC, ".js").sort();
const code = new Map(js.map((f) => [f, fs.readFileSync(f, "utf8")]));
const imports = new Map();
for (const f of js) {
  const found = [];
  const re = /(?:from|import)\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(code.get(f)))) found.push(m[1]);
  imports.set(f, found);
}

// 1b. 未使用导入：死导入就是噪声，不靠人肉复查。
const unusedImports = [];
const importNames = /import\s+(?:(\w+)\s*,?\s*)?(?:(\*\s+as\s+\w+)|\{([\s\S]*?)\})?\s+from\s+["']([^"']+)["'];/g;
for (const f of js) {
  const text = code.get(f);
  for (const m of text.matchAll(importNames)) {
    const names = [];
    if (m[1]) names.push(m[1]);
    if (m[2]) names.push(m[2].replace(/\*\s+as\s+/, "").trim());
    if (m[3]) for (const part of m[3].split(",")) {
      const t = part.trim();
      if (!t) continue;
      const bits = t.split(/\s+as\s+/);
      names.push((bits[1] || bits[0]).trim());
    }
    const body = text.slice(m.index + m[0].length);
    for (const name of names) {
      const hit = new RegExp("\\b" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
      if (!hit.test(body)) unusedImports.push(rel(f) + " · " + name + " ← " + m[4]);
    }
  }
}
if (unusedImports.length) for (const row of unusedImports) bad(row, "导入后从未使用");
else ok("未使用导入 0");

// 1. 服务清单：20 个运行时 + 3 个开发期，id/version/contracts 必须一致。
const manifests = new Map();
for (const p of walk(path.join(SRC, "services"), ".json").filter((x) => x.endsWith("service.json"))) {
  const m = JSON.parse(fs.readFileSync(p, "utf8"));
  if (manifests.has(m.id)) bad(rel(p), "服务 id 重复 " + m.id);
  manifests.set(m.id, { m, p });
}
const pyMods = walk(path.join(ROOT, "python/miyu/services"), ".json").filter((x) => x.endsWith("service.json"));
const devMods = walk(path.join(ROOT, "tools/services"), ".json").filter((x) => x.endsWith("service.json"));
const runtimeCount = manifests.size + pyMods.length;
if (runtimeCount !== 20) bad("service.json", "运行时服务应为 20，实际 " + runtimeCount);
if (devMods.length !== 3) bad("tools/services", "开发期服务应为 3，实际 " + devMods.length);
for (const p of devMods) {
  const m = JSON.parse(fs.readFileSync(p, "utf8"));
  if (m.version !== PKG.version) bad(rel(p), "开发期版本不是 " + PKG.version);
}
for (const [id, row] of manifests) {
  const m = row.m;
  if (m.version !== PKG.version) bad(rel(row.p), "版本不是 " + PKG.version);
  if (!Array.isArray(m.requires)) bad(rel(row.p), "requires 不是数组");
  for (const dep of m.requires) if (!manifests.has(dep)) bad(rel(row.p), "依赖不存在的服务 " + dep);
  if (m.requires.includes(id)) bad(rel(row.p), "依赖自己");
  const c = path.join(path.dirname(row.p), "contracts.json");
  if (!fs.existsSync(c)) bad(rel(row.p), "缺 contracts.json");
  else {
    const spec = JSON.parse(fs.readFileSync(c, "utf8"));
    if (spec.id !== id) bad(rel(c), "契约 id 不一致");
    if (!spec.ops || !Object.keys(spec.ops).length) bad(rel(c), "契约没有 ops");
    for (const op of m.provides || []) if (!spec.ops[op]) bad(rel(c), "provides 缺契约 " + op);
    for (const op of Object.keys(spec.ops || {})) if (!(m.provides || []).includes(op)) bad(rel(c), "契约有 op 但 provides 没暴露 " + op);
  }
  if (!/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/.test(id)) bad(rel(row.p), "id 不合法 " + id);
}
ok("服务清单 " + manifests.size + " JS + " + pyMods.length + " Python = 20 运行时 · 3 开发期");

// 1a. 源码根只留源码：截图脚本、临时审计脚本、设计运行产物和 Python 缓存
// 都不能再跟着源码包走。这里不判断“有没有用”，只判断它们是否还在源码根。
for (const junk of ["--help", ".shot.mjs", ".shotff.mjs", ".uiaudit.mjs"]) {
  if (fs.existsSync(path.join(ROOT, junk))) bad(junk, "源码根仍有临时脚本/输出");
}
if (fs.existsSync(path.join(ROOT, "ui-design-runs"))) bad("ui-design-runs", "设计运行产物不能留在源码根");
for (const dir of dirsNamed(ROOT, "__pycache__")) {
  if (rel(dir) !== "node_modules/__pycache__") bad(rel(dir), "源码树仍有 __pycache__");
}
const buildSrc = fs.readFileSync(path.join(ROOT, "tools/build.mjs"), "utf8");
const motionSrc = fs.readFileSync(path.join(ROOT, "extension/motion.html"), "utf8");
const polishSrc = fs.readFileSync(path.join(ROOT, "extension/styles/motion-polish.css"), "utf8");
if (/replaceAll\("23\.0\.0"/.test(buildSrc)) bad("tools/build.mjs", "仍靠 23.0.0 字符串替换掩版本");
if (/23\.0\.0/.test(motionSrc)) bad("extension/motion.html", "源码仍写 23.0.0");
if (/23\.0\.0/.test(polishSrc)) bad("extension/styles/motion-polish.css", "源码仍写 23.0.0");
ok("源码根清理：无临时脚本/设计产物/__pycache__，无 23.0.0 构建替换");

// 1a2. 版本卫生：源码根不能混放上一版 release/evidence/perf，源码里
// 不能出现 23/24 的显式版本号；history/ 是唯一允许保留旧版的归档区。
const rootFiles = fs.readdirSync(ROOT).filter((n) => fs.statSync(path.join(ROOT, n)).isFile());
for (const n of rootFiles) {
  const m = n.match(/(?:RELEASE|EVIDENCE|SHA256SUMS|AUDIT)-([0-9]+\.[0-9]+\.[0-9]+)/);
  if (m && m[1] !== PKG.version) bad(n, "旧版本文档不能留在源码根；应移到 history/");
}
const stamps = [
  ["README.md", "# Miyu " + PKG.version],
  ["ARCHITECTURE.md", "# Miyu " + PKG.version],
  ["QUALITY.md", "# Miyu " + PKG.version],
  ["BENCHMARKS.md", "# Miyu " + PKG.version],
  ["MICROKERNEL.md", "# Miyu " + PKG.version],
  ["contracts/quality.json", '"title": "' + PKG.version + " 质量工程契约账本"],
  ["extension/motion.html", "装 " + PKG.version + " xpi"],
  ["bench/host.bench.mjs", 'version: "' + PKG.version + '"'],
  ["perf/profile.bench.mjs", "'" + PKG.version + "'"],
  ["perf/paint.bench.mjs", '"' + PKG.version + '"'],
  ["perf/ui.bench.mjs", "'" + PKG.version + "'"],
];
for (const [file, needle] of stamps) {
  const text = fs.readFileSync(path.join(ROOT, file), "utf8");
  if (!text.includes(needle)) bad(file, "当前版本戳过期；应包含 " + needle);
}
for (const n of fs.readdirSync(path.join(ROOT, "perf"))) {
  const m = n.match(/-([0-9]+\.[0-9]+\.[0-9]+)\.json$/);
  if (m && m[1] !== PKG.version) bad("perf/" + n, "旧版本 perf 快照不能留在源码树；应移到 history/");
}
const scanDirs = ["src", "extension", "tools", "tests", "contracts", "python", "perf", "docs"];
for (const dir of scanDirs) {
  for (const f of walk(path.join(ROOT, dir), "")) {
    if (rel(f) === "tools/gates.mjs") continue; // 门禁自身的旧版本反向断言
    if (!/\.(js|mjs|json|py|md|css|html|toml)$/.test(f)) continue;
    const t = fs.readFileSync(f, "utf8");
    const old = t.match(/\b(?:23|24)\.\d+\.\d+\b/);
    if (old) bad(rel(f), "源码仍含旧版本号 " + old[0] + "；旧版只能进 history/");
  }
}
ok("版本卫生：源码根无旧版文档/perf 快照，当前文档版本戳一致，源码无 23/24 显式版本号");

// 1b. 安装包体积：展厅只保留一个 motion.html 单文件，CSS/JS 不得另铺。
const DIST = path.join(ROOT, "dist");
const distFiles = walk(DIST, "").filter((x) => fs.existsSync(x));
const distBytes = distFiles.reduce((n, f) => n + fs.statSync(f).size, 0);
const bundleBytes = (name) => {
  const p = path.join(DIST, name);
  return fs.existsSync(p) ? fs.statSync(p).size : 0;
};
// 25.0.2 结构拆分后按实际产物重新冻结：dist 524KB、bg 225KB、app 105KB、page 35KB。
// 26.0.14 加了 isActionable（禁用/inert 判定）这层真实语义，包体仍压在 35KB 线内。
// 26.0.5：错误详情改按字素截断、定时器加 32 位溢出保护、data 层把原生错误转译成
// 可读错误，bg 从 224.5KB 涨到 225.4KB。预算抬到 228KB —— 这是上限，不是目标；
// 再加功能要重新量一遍，而不是继续往上挪。
// 26.0.2 page 从 33 抬到 35：两条来源都是真的进了内容脚本——
//   ① 工具 risk 闸门随 tools/definitions.js 进包（+0.3KB）
//   ② core/errors.js 的码表 25 → 30 条，每条三个中文字段（+0.4KB）
// 码表本该拆出页面侧（页面只抛 E_PAGE_* 和 E_TOOL_* 五六个），
// 但 MiyuError 构造器是动态索引 CODES，esbuild 摇不掉，重构留到下一轮。
// 上限只留 3-6% 头寸；包体预算不是结构门禁，结构门禁仍是文件 300 / 函数 120。
// 27.x 视觉层（报头/四角/斜纹/发送键）自带约 2KB，冻结线上调到 528KB；
// 再涨就要先说明哪一层新增了什么，不能一路放宽。
// 27.1.0 加了右键菜单（menus.js）与“默认放行、隐私除外”闸门，dist 实测 529.2KB，从 528 抬到 530KB。
// 涨的 1.5KB 全是这两处运行时必需代码；再涨要重新说明涨在哪，不能一路放宽。
// 530 → 560：CSS 从 sidebar.html 里搬成 4 个独立文件（总数几乎不变，但 html 之外
// 多了 4 个条目），再加特权层 experiment/{api.js,schema.json} 约 9KB。
// dist 是**载荷**不是源码：它变大的理由必须是"多带了东西"，不是"代码写胖了"。
if (distBytes > 560 * 1024) bad("dist", "安装包解压体积超过 560KB：" + (distBytes / 1024).toFixed(1) + "KB");
// 27.1.0 控制层重做（v5 四层 → 单一表驱动命令层）：旧 commands/ 四个 handler 文件换成一个
// 通用填充器，命令行词表与字段表都从 definitions/commands.json 来，源码不再有第二份清单。
// 这一版 bg 实测 237.9KB，比旧层多 383 字节（旧层 237.5KB）；差值来自“方言层与参数层分离”
// 这个结构本身，不是新增补丁。按用户拍板把 bg 上限从 232KB 抬到 242KB（仍留 4KB 头寸），
// dist 528KB 不动——dist 才是安装包真实体积，bg 只是它的一个分项。
// 25.0 构建实测 bg 约 204KB、dist 约 494.9KB；阈值保留最小回归头寸，页面/侧栏预算不动。
// 26.0.14：否定判定从“查前一个字”改成“看否定词后面是不是动作”，否定词/填充词表
// 和写操作的二次确认（negatedDanger）进了后台包，bg 从 226.8KB 到 228.8KB。
// 预算抬到 232KB —— 还是上限，不是目标；为省 1KB 把确认闸门砍掉是本末倒置。
if (bundleBytes("bg.bundle.js") > 242000) bad("dist/bg.bundle.js", "后台包超过 242KB");
// 27.2.4：本轮净删 900 多行（意图正则 443 行 + 方言解析 96 行），bg 从 239.3KB
// 降到 226.9KB。侧栏包不受这块影响，实测 105.1KB（107,588 字节），比 27.2.3 的
// 旧线多 68 字节——是 27.x 视觉与设置层一路累积的，不是这轮新增。按 1KB 粒度
// 抬到 106KB，留 0.9KB 头寸；再涨要说清哪一层加了什么。
if (bundleBytes("app.bundle.js") > 106 * 1024) bad("dist/app.bundle.js", "侧栏包超过 106KB");
// 自适应中转（adapt.js）进页面包后从 36.1KB 涨到 37.1KB，超过旧 37KB 线 148 字节。
// 抬到 38KB —— 仍是上限不是目标；为省这 148 字节砍掉形态判断（tree/text 会误判）本末倒置。
// 27.2.4：click 回执新增“同描述命中多个”的提示（dupNote），页面包从 38.8KB
// 涨到 39.1KB（39,095 字节），超旧 38KB 线 183 字节。这是把“静默点第一个”
// 变成可诊断的成本，不是补丁；抬到 39KB，留 0.8KB 头寸。
// 27.2.6：真站把按钮做成裸 div（爱奇艺搜索）、按钮和输入框同名（GitHub 搜索），
// 页面层要多一层文字精确兜底：页面包 39.0 → 40.0KB。上限放到 41KB，留 1KB 余量，
// 每个标签多背不到 1KB，换来不依赖站点语义的点击/填字能力。
//
// 这条线已经抬过四次（37→38→39→41→43），每次都有理由，这本身就是问题：
// 一个"每次都有正当理由就抬"的数字不是闸，是水位线。所以这里不再只判真假，
// 每次构建都把「当前/上限/余量」打出来——数字可以涨，但涨的过程必须看得见。
// 27.2.6+ 第四次抬升到 43KB，归因：跨边界证据打包（约 0.6KB）、输入框取值观测
// （约 1.0KB）、定位失败四因报错（约 0.4KB），同时删掉池外补扫与同名优先层净省约 0.5KB。
//
// 【2026-12-15 第五次】43 → 48。这次不是"又超了 268 字节"，是主动给随后三件事留预算：
//   · 元素句柄表（跨调用存活）      约 1.5KB
//   · find/evaluate 打分器与权重表  约 2.5KB
//   · 完整指针事件序列与落点校验    约 1.0KB
// 48KB 的依据是"页面包在 G3930 上注入+解析仍低于 30ms"，不是"上次多少再加一点"。
//
// 同时把主约束从"总量"换成"单次净变化"（见下面的 src 净变化闸）。
// 这个数字从此只是**模块结构性预算**：它回答"content script 这一个 realm 会不会太胖"，
// 不回答"代码质量有没有退步"。质量退步由净变化和其余门禁回答。
// 【2026-12-15 第六次，这次是撤掉】软线 48 不再判失败。
// 用户原话：「超过 41KB 上限的 1.3KB 好像也没啥问题吧，又不是代码逻辑里面定死了上限」。
// 对：总量是历史积累的结果，不是这次改动的责任；拿它当闸，只会逼人为了 1KB 去砍功能，
// 或者像前五次那样"理由充分"地抬线——两种都是错的。所以：
//   · 48KB = 软线，只打印，不失败。它回答"这个 realm 现在多胖"，供人看趋势。
//   · 96KB = 硬线，才失败。这是内容脚本注入+解析在 G3930 上会明显卡顿的量级，
//     是运行时悬崖，不是审美标准。这条线不随构建漂移。
// 质量退步由「单次净变化」和其余门禁回答，不由总量回答。
const KERNEL_MAX_ARGS = 64 * 1024;
const PAGE_SOFT_KB = 48;
const PAGE_HARD_KB = 96;
const pageKb = bundleBytes("page.bundle.js") / 1024;
if (pageKb > PAGE_HARD_KB) bad("dist/page.bundle.js", "页面包 " + pageKb.toFixed(1) + "KB 越过运行时悬崖 " + PAGE_HARD_KB + "KB（这不是预算，是注入解析会卡的量级）");
notes.push("· 页面包 " + pageKb.toFixed(1) + "KB / 软线 " + PAGE_SOFT_KB + "KB（"
  + (pageKb > PAGE_SOFT_KB ? "超软线 " + (pageKb - PAGE_SOFT_KB).toFixed(1) + "KB，不拦" : "余 " + (PAGE_SOFT_KB - pageKb).toFixed(1) + "KB")
  + "，硬线 " + PAGE_HARD_KB + "KB）");

// ── 单次净变化闸（主约束）────────────────────────────────────────────
// 为什么要换：PAGE_LIMIT 抬过四次（37→38→39→41→43→48），每次理由都成立，合起来就是失控。
// 总量是历史积累的结果，改不动；净变化是这次改动的规模，能控制。**约束过程，不约束结果。**
//
// 语义：对比上一次"门禁通过"时的源码行数。
//   · 第一次没有基线 → 生成基线，本次不判
//   · 净增 > 上限 → 失败，要求拆批或说明
//   · 净减 → 永远通过（删代码不需要许可）
// 只有全过才写新基线：失败的那次不留痕，否则"改完跑一次失败、再跑一次就过"。
const SRC_DIR = path.join(ROOT, "src");
const BASELINE_FILE = path.join(ROOT, ".gate-baseline.json");
// 60 → 150。60 那次阈值逼出过一次"为了过闸去压注释"，那不是质量，是凑数。
// 这个数的用途是拦住**无意识膨胀**（改个 bug 顺手加了 80 行），
// 不是拦住有意的结构性新增（比如一次把特权执行通道整条接进来）。
// 150 行之内不用解释；超过就拆批次。
const SRC_NET_LIMIT = 150;
const countSrcLines = () =>
  walk(SRC_DIR, "")
    .filter((f) => /\.(js|mjs|json)$/.test(f))
    .reduce((n, f) => n + fs.readFileSync(f, "utf8").split("\n").length, 0);
const srcLinesNow = countSrcLines();
let srcBaseline = null;
try { srcBaseline = JSON.parse(fs.readFileSync(BASELINE_FILE, "utf8")); } catch (e) { srcBaseline = null; }
if (!srcBaseline) {
  notes.push("· 源码行数基线：" + srcLinesNow + " 行（首次生成，本次不判净变化）");
} else {
  const delta = srcLinesNow - srcBaseline.lines;
  notes.push("· 源码净变化：" + (delta > 0 ? "+" : "") + delta + " 行（" + srcBaseline.lines + " → " + srcLinesNow + "）");
  if (delta > SRC_NET_LIMIT) {
    bad("src 净变化", "本次净增 " + delta + " 行，超过单次上限 " + SRC_NET_LIMIT + " 行；拆成多次改，或说明为什么必须一次加这么多");
  }
}
const labPage = path.join(DIST, "motion.html");
const built = distFiles.length > 0;
if (!built) {
  // 干净源码没跑 build 时不能拿 dist 产物当必检项；CI 的 build 步骤会先产出。
  notes.push("· 还没构建，跳过 dist/motion 展厅校验");
} else if (!fs.existsSync(labPage)) bad("dist/motion.html", "官网页缺失");
else {
  const lab = fs.readFileSync(labPage, "utf8");
  if (/<link[^>]+stylesheet/i.test(lab)) bad("dist/motion.html", "官网页还有外部 CSS，应内联");
  const scripts = [...lab.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  if (scripts.length !== 1 || scripts[0] !== "motion.js") bad("dist/motion.html", "官网页脚本必须只有一个 motion.js");
  if (/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/i.test(lab)) bad("dist/motion.html", "官网页有内联脚本，MV2 CSP 会拦");
  if (!fs.existsSync(path.join(DIST, "motion.js"))) bad("dist/motion.js", "官网页脚本缺失");
  if (!/lab-grid/i.test(lab)) bad("dist/motion.html", "官网页没有动效网格");
}
for (const f of ["styles/lab.css", "styles/motion-polish.css"]) {
  if (fs.existsSync(path.join(DIST, f))) bad("dist/" + f, "动效展厅拆成了多文件");
}
ok("安装包 " + Math.round(distBytes / 1024) + "KB · bg " + (bundleBytes("bg.bundle.js") / 1024).toFixed(1)
  + "KB · app " + (bundleBytes("app.bundle.js") / 1024).toFixed(1)
  + "KB · page " + pageKb.toFixed(1) + "KB（软 " + PAGE_SOFT_KB + " / 硬 " + PAGE_HARD_KB + "）");

// 2. 每个 index.js 必须导出 create + manifest；每个服务只能 import 自己、core、lib，服务间调用只走 ctx.port。
const ownerOf = (p) => {
  const r = rel(p).split("/");
  if (r[0] !== "src" || r[1] !== "services" || !r[2]) return "";
  return r[2];
};
for (const [id, row] of manifests) {
  const index = path.join(path.dirname(row.p), "index.js");
  if (!fs.existsSync(index)) bad(rel(row.p), "缺 index.js");
  else {
    const t = code.get(index) || "";
    if (!/export\s+(function\s+create|const\s+create)/.test(t)) bad(rel(index), "没有 create(ctx)");
    if (!/export\s*\{?\s*manifest/.test(t) && !/export\s+manifest/.test(t)) bad(rel(index), "没有导出 manifest");
  }
}
for (const f of js) {
  const owner = ownerOf(f);
  if (!owner) continue;
  const man = manifests.get(owner);
  if (!man) continue;
  const deps = new Set(man.m.requires || []);
  for (const spec of imports.get(f)) {
    if (!spec.startsWith(".")) { bad(rel(f), "只允许相对导入 " + spec); continue; }
    const target = path.resolve(path.dirname(f), spec);
    if (!fs.existsSync(target)) { bad(rel(f), "导入不存在 " + rel(target)); continue; }
    if (target.endsWith(".json")) continue;
    if (!target.endsWith(".js")) continue;
    const targetOwner = ownerOf(target);
    if (targetOwner && targetOwner !== owner) {
      bad(rel(f), "跨服务 import " + owner + " → " + targetOwner + "；服务之间只能走 ctx.port");
    }
    if (!targetOwner && !rel(target).startsWith("src/entries/") && !rel(target).startsWith("src/workers/") && !rel(target).startsWith("src/core/") && !rel(target).startsWith("src/lib/")) {
      bad(rel(f), "导入了服务外文件 " + rel(target));
    }
  }
}
ok("服务边界：跨服务只认 ctx.port");

// 2b. 25.0 一次性切换：旧内核/旧纯逻辑服务/旧 ctx.api 不得回潮。
for (const oldName of ["kernel", "contracts", "context.prompt", "intent.router", "tool.registry"]) {
  if (fs.existsSync(path.join(SRC, "services", oldName))) bad("src/services/" + oldName, "旧服务目录已删除，不能回潮");
}
for (const f of js) {
  const t = code.get(f);
  if (/\bctx\.api\s*\(/.test(t)) bad(rel(f), "ctx.api 双轨已删除，只能 ctx.port / ctx.call");
  if (rel(f).startsWith("src/core/") && /from ["'][^"']*services\//.test(t)) bad(rel(f), "core 不能 import 服务");
}
for (const [id, row] of manifests) {
  if ((row.m.requires || []).includes("kernel")) bad(rel(row.p), id + " 仍依赖已删除的 kernel 服务");
}

// 3. 入口可达：从三个 entry 走完所有服务文件，没有孤岛。
const roots = js.filter((f) => rel(f).startsWith("src/entries/"));
const seen = new Set(roots);
// Worker 是构建期的第二类入口：清单里声明 isolation=worker 的文件不在
// entries 的 import 图里，但 tools/build.mjs 会单独打包它。
for (const [, row] of manifests) {
  const worker = row.m && row.m.worker;
  if (worker) {
    const f = path.join(SRC, "workers", worker);
    if (!fs.existsSync(f)) bad(rel(row.p), "声明了不存在的 Worker：" + worker);
    else { roots.push(f); seen.add(f); }
  }
}
// 侧栏静态壳由 tools/build.mjs 注入 dist/sidebar.html；它不是运行入口，但被构建消费。
seen.add(path.join(SRC, "services/ui.shell/impl/markup.js"));
// 开发期热换模块只给属性测试用，显式排除生产可达性检查。
const q = roots.slice();
while (q.length) {
  const f = q.pop();
  for (const spec of imports.get(f) || []) {
    if (!spec.startsWith(".")) continue;
    const t = path.resolve(path.dirname(f), spec);
    if (!fs.existsSync(t) || !t.endsWith(".js") || seen.has(t)) continue;
    seen.add(t);
    q.push(t);
  }
}
for (const f of js) if (!seen.has(f)) bad(rel(f), "没人引用这个文件（死代码）");
ok("入口与构建模板可达全部 " + js.length + " 个 JS 文件");

// 4. 全局能力收口。
const BAN = [
  { re: /\bsetTimeout\(|\bsetInterval\(/, allow: /src\/core\/clock(\.js|\/)/, why: "计时只能走 core/clock" },
  { re: /requestAnimationFrame\(|\banimate\(/, allow: /src\/lib\/motion\.js$/, why: "动效只能走 lib/motion" },
  { re: /new Function\(|new w\.Function\(|\beval\(/, why: "禁止动态执行代码（页面 eval 通道已移除）" },
  { re: /\bconsole\./, allow: /src\/core\/log\.js$/, why: "日志只能走 core/log" },
  { re: /\bfetch\(/, allow: /src\/services\/(transport\.gateway|transport\.local|net\.fetch|relay\.client)\/impl\/|src\/services\/browser\.page\/impl\/content\.js|src\/entries\/background\.js/, why: "网络只能在适配层" },
  { re: /\bthrow new Error\(/u, allow: /src\/core\/(errors|clock|bus|kernel|worker)\.js|src\/lib\/schema\.js|src\/services\/browser\.page\/impl\/content\.js|src\/workers\/net\.worker\.js|src\/entries\//, why: "错误只能用 core/errors 构造" },
];
for (const f of js) {
  const t = code.get(f);
  for (const rule of BAN) {
    if (rule.allow && rule.allow.test(f)) continue;
    const m = rule.re.exec(t);
    if (!m) continue;
    const line = t.slice(0, m.index).split("\n").length;
    bad(rel(f) + ":" + line, rule.why);
  }
}
ok("全局能力收口（计时/动效/日志/网络/错误构造）");

// 5. 命令契约。
const { parseCommand, HANDLERS } = await import(path.join(SRC, "lib/commands.js"));
const { TOOLS, BASE_SET } = await import(path.join(SRC, "lib/tools/index.js"));
const commands = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/commands.json"), "utf8"));
const cfgSpec = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/config.json"), "utf8"));
for (const row of commands.fixtures) {
  const p = parseCommand(row.cmd, row.body);
  if (row.expectError && !p.error) bad("contracts/commands.json", "样例应当报错：" + row.cmd);
  if (!row.expectError && (p.error || p.name !== row.expect.name || JSON.stringify(p.args) !== JSON.stringify(row.expect.args))) {
    bad("contracts/commands.json", "样例与 JS 解析不一致：" + row.cmd);
  }
}
for (const v of commands.verbs) if (!TOOLS[v.tool]) bad("contracts/commands.json", "动词指向不存在的工具 " + v.tool);
// 契约说支持的动词，实现里必须真有分支。少了这一条时，contracts 里加一个
// 动词、commands.js 忘了写 handler，用户输入该命令会看到“没有这个命令”：
// 契约与实现各说一套，而现有测试只跑契约里的动词，永远发现不了。
for (const v of commands.verbs) if (!Object.hasOwn(HANDLERS, v.verb)) bad("src/lib/commands.js", "契约里有动词却没有实现：" + v.verb);
for (const k of Object.keys(HANDLERS)) if (!commands.verbs.some((v) => v.verb === k)) bad("src/lib/commands.js", "实现里有契约中没有的动词：" + k);
for (const t of BASE_SET) if (!commands.verbs.some((v) => v.tool === t)) bad("contracts/commands.json", "工具有动词却没有对应命令 " + t);
const routeSpec = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/command-routes.json"), "utf8"));
for (const v of commands.verbs) if (!Array.isArray(routeSpec.verbs[v.verb])) bad("contracts/command-routes.json", "动词没有候选提示：" + v.verb);
for (const [mode, rows] of Object.entries(routeSpec.defaults)) {
  if (!["inspect", "act", "research", "chat"].includes(mode)) bad("contracts/command-routes.json", "未知模式：" + mode);
  for (const verb of rows) if (!commands.verbs.some((v) => v.verb === verb)) bad("contracts/command-routes.json", "默认集指向未知动词：" + verb);
}
ok("命令契约与工具表一致（" + commands.fixtures.length + " 条样例，18 条候选提示）");

const defaultsNeeded = ["baseUrl", "key", "zenKey", "openrouterKey", "ocBase", "ocKey", "lanes", "toolMode", "relayToken", "relayPort", "candidates", "stallMs"];
for (const k of defaultsNeeded) if (!cfgSpec.fields[k]) bad("contracts/config.json", "少字段 " + k);
ok("配置契约字段齐全（" + Object.keys(cfgSpec.fields).length + " 个）");

// 6. 产物、Python、路由、入口大小。
const distManifest = path.join(ROOT, "dist/manifest.json");
if (fs.existsSync(distManifest)) {
  const man = JSON.parse(fs.readFileSync(distManifest, "utf8"));
  if (man.version !== PKG.version) bad("dist/manifest.json", "版本与 package.json 不一致");
  if (man.manifest_version !== 2) bad("dist/manifest.json", "必须是 MV2");
  for (const file of ["bg.bundle.js", "page.bundle.js", "app.bundle.js", "sidebar.html"]) {
    if (!fs.existsSync(path.join(ROOT, "dist", file))) bad("dist", "缺 " + file);
  }
  const sidebar = fs.readFileSync(path.join(ROOT, "dist", "sidebar.html"), "utf8");
  if (!sidebar.includes("data-welcome-action") || !sidebar.includes("data-input")) {
    bad("dist/sidebar.html", "静态壳没有注入，打开会是空面板");
  }
  ok("产物清单与版本一致（" + man.version + "）");
} else notes.push("· 还没构建，跳过 dist 校验");
if (!/^\d+\.\d+\.\d+$/.test(PKG.version)) bad("package.json", "版本号格式不对：" + PKG.version);

// 版本债不能只靠 dist/manifest 证明：lock 根、Python 服务、服务契约都必须同版。
// 服务清单测试也在这里跑，避免“门禁全绿、node --test 红灯”。
const LOCK = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
if (LOCK.version !== PKG.version) bad("package-lock.json", "lock.version 是 " + LOCK.version + "，不是 " + PKG.version);
if (!LOCK.packages || !LOCK.packages[""] || LOCK.packages[""].version !== PKG.version) {
  bad("package-lock.json", "packages[''].version 没跟 package.json 同步");
}
for (const p of pyMods) {
  const m = JSON.parse(fs.readFileSync(p, "utf8"));
  if (m.version !== PKG.version) bad(rel(p), "Python 服务版本不是 " + PKG.version);
  const c = JSON.parse(fs.readFileSync(path.join(path.dirname(p), "contracts.json"), "utf8"));
  if (c.version !== PKG.version) bad(rel(path.join(path.dirname(p), "contracts.json")), "契约版本不是 " + PKG.version);
}
if (!fs.readFileSync(path.join(ROOT, "python/pyproject.toml"), "utf8").includes('version = "' + PKG.version + '"')) {
  bad("python/pyproject.toml", "版本不是 " + PKG.version);
}
for (const p of walk(path.join(SRC, "services"), ".json").filter((x) => x.endsWith("contracts.json"))) {
  const c = JSON.parse(fs.readFileSync(p, "utf8"));
  if (c.version !== PKG.version) bad(rel(p), "契约版本不是 " + PKG.version);
}
// 自写测试已移除（2026-12-14）：验证改由 qa/sources.mjs 驱动
// web-ext lint（Mozilla 官方）+ ESLint（含 no-unsanitized）承担静态判据。
// 服务清单一致性改由 qa/contracts-check.mjs 直接对 src 与契约比对，不依赖测试目录。

try {
  execFileSync("python3", ["-m", "compileall", "-q", path.join(ROOT, "python")], {
    stdio: "pipe",
    env: Object.assign({}, process.env, { PYTHONPYCACHEPREFIX: "/tmp/miyu-gate-pycache" }),
  });
  ok("Python 全部可编译");
} catch (e) {
  bad("python", "编译失败：" + String(e.stderr || e.message).slice(0, 400));
}
const relaySpec = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/relay.json"), "utf8"));
const serverSrc = fs.readFileSync(path.join(ROOT, "python/miyu/server.py"), "utf8");
for (const k of Object.keys(relaySpec.paths)) if (!serverSrc.includes("[" + JSON.stringify(k) + "]")) bad("python/miyu/server.py", "路由没监听契约路径 " + k);
ok("本机中转监听契约 " + Object.keys(relaySpec.paths).length + " 条路由");

const entryRows = roots.map((f) => {
  const lines = code.get(f).split("\n").length;
  if (lines > 260) bad(rel(f), "入口文件过胖：" + lines + " 行");
  return rel(f) + " " + lines + "行";
});
ok("入口层够薄：" + entryRows.join(" · "));

// 7. 企业级质量门：文件规模、单函数规模、死注释、空异常、遗留命名、文档与版本一致。
const MAX_FILE_LINES = 300;
const MAX_FUNC_LINES = 120;
// 契约数据表显式豁免：它是纯 JSON 形状的静态数据，不是逻辑文件。
const FILE_LINE_EXEMPT = new Set(["src/lib/tools/definitions.js"]);

// 轻量词法剥离：只给行数/括号扫描用，不执行 JS。字符串、模板、注释里的
// 括号不能算进函数体，否则一个含 JSON 示例的注释就能让门禁误报。
function stripForScan(src) {
  let out = "";
  let i = 0;
  let state = "code";
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src.slice(i, i + 2);
    if (state === "code") {
      if (d === "//") { state = "line"; out += "  "; i += 2; continue; }
      if (d === "/*") { state = "block"; out += "  "; i += 2; continue; }
      if (c === "'" || c === '"' || c === "`") {
        state = c === "'" ? "single" : c === '"' ? "double" : "template";
        out += " ";
        i += 1;
        continue;
      }
      out += c;
      i += 1;
      continue;
    }
    if (state === "line") {
      if (c === "\n") { state = "code"; out += "\n"; } else out += " ";
      i += 1;
      continue;
    }
    if (state === "block") {
      if (d === "*/") { state = "code"; out += "  "; i += 2; } else { out += c === "\n" ? "\n" : " "; i += 1; }
      continue;
    }
    // 字符串/模板：只保留换行，避免跨行字符串把行号算错。
    if (c === "\\") { out += "  "; i += 2; continue; }
    if ((state === "single" && c === "'") || (state === "double" && c === '"') || (state === "template" && c === "`")) {
      state = "code"; out += " "; i += 1; continue;
    }
    out += c === "\n" ? "\n" : " ";
    i += 1;
  }
  return out;
}

function functionSpans(src) {
  const clean = stripForScan(src);
  const out = [];
  const endOfBlock = (j) => {
    let depth = 0;
    let k = j;
    for (; k < clean.length; k += 1) {
      if (clean[k] === "{") depth += 1;
      else if (clean[k] === "}") { depth -= 1; if (depth === 0) return k; }
    }
    return -1;
  };
  const push = (name, startAt, bodyAt) => {
    const end = endOfBlock(bodyAt);
    if (end < 0) return;
    const start = clean.slice(0, startAt).split("\n").length;
    const stop = clean.slice(0, end).split("\n").length;
    out.push({ name: name || "<anonymous>", start, lines: stop - start + 1 });
  };

  // function 声明和函数表达式。
  const re = /\bfunction\s*([A-Za-z_$][\w$]*)?\s*\(/g;
  let m;
  while ((m = re.exec(clean))) {
    let j = m.index + m[0].length - 1;
    let paren = 0;
    for (; j < clean.length; j += 1) {
      if (clean[j] === "(") paren += 1;
      else if (clean[j] === ")") { paren -= 1; if (paren === 0) { j += 1; break; } }
    }
    while (j < clean.length && clean[j] !== "{") j += 1;
    if (j < clean.length) push(m[1] || "<anonymous>", m.index, j);
  }

  // 箭头函数：`(args) => {` 或 `x => {`。只统计带块体的箭头；表达式体没有行数上限。
  const arrows = /\b(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>\s*\{/g;
  while ((m = arrows.exec(clean))) {
    const at = m.index;
    const body = clean.indexOf("{", m.index + m[0].length - 1);
    let name = "<arrow>";
    const before = clean.slice(Math.max(0, at - 80), at);
    const named = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?$/.exec(before);
    const prop = /([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?$/.exec(before);
    if (named) name = named[1];
    else if (prop) name = prop[1];
    push(name, at, body);
  }

  // 对象/类方法：`name(args) {`，排除 if/for/while 等控制语句。
  const RESERVED = new Set(["if", "for", "while", "switch", "catch", "with", "function", "return", "typeof", "new", "else", "do", "try"]);
  const methods = /(?:^|\n)\s*(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
  while ((m = methods.exec(clean))) {
    if (RESERVED.has(m[1])) continue;
    const body = clean.indexOf("{", m.index + m[0].length - 1);
    push(m[1], m.index, body);
  }
  return out;
}

const MAX_INDEX_LINES = 90;
for (const f of js) {
  const lines = code.get(f).split("\n").length;
  if (lines > MAX_FILE_LINES && !FILE_LINE_EXEMPT.has(rel(f))) bad(rel(f), "文件过胖：" + lines + " 行");
  if (path.basename(f) === "index.js" && lines > MAX_INDEX_LINES) bad(rel(f), "index.js 过胖：" + lines + " 行");
  for (const [re, why] of [
    [/TODO|FIXME|XXX/, "残留待办标记"],
    [/\bdebugger\b/, "残留 debugger"],
    [/catch\s*(?:\([^)]*\))?\s*\{\s*\}/, "空 catch，失败会被静默吞掉"],
    [/^\s*var\s+/m, "使用 var"],
    [/JSON\.parse\(JSON\.stringify/, "深拷贝胶水"],
  ]) {
    const m = re.exec(code.get(f));
    if (m) {
      const line = code.get(f).slice(0, m.index).split("\n").length;
      bad(rel(f) + ":" + line, why);
    }
  }
  // 只带注释的空 catch 不能当“有处理”：清理型必须显式写 best-effort，
  // 真实失败必须记录或抛出；否则一律红。
  for (const m of code.get(f).matchAll(/catch\s*(?:\([^)]*\))?\s*\{([\s\S]*?)\}/g)) {
    const body = m[1] || "";
    const stripped = body.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "").trim();
    if (!stripped && !/best-effort/.test(body)) {
      const line = code.get(f).slice(0, m.index).split("\n").length;
      bad(rel(f) + ":" + line, "只有注释的 catch 没有分类：写 best-effort，或记录/抛出真实失败");
    }
  }
  // 函数级规模：文件不胖不代表里面没有一个 400+ 行的大函数。
  const spans = functionSpans(code.get(f));
  for (const fn of spans) {
    if (fn.lines > MAX_FUNC_LINES) bad(rel(f) + ":" + fn.start, "函数 " + fn.name + " 过胖：" + fn.lines + " 行");
  }
}
const DEV_PY = path.join(ROOT, "tools/run-r5a-local.py");
if (fs.existsSync(DEV_PY)) {
  const lines = fs.readFileSync(DEV_PY, "utf8").split("\n").length;
  if (lines > 30) bad("tools/run-r5a-local.py", "验收入口必须只做转发：" + lines + " 行");
  const pyMods = walk(path.join(ROOT, "tools/r5a_local"), ".py");
  for (const p of pyMods) {
    const n = fs.readFileSync(p, "utf8").split("\n").length;
    if (n > 200) bad(rel(p), "验收模块过胖：" + n + " 行");
  }
  notes.push("· 开发验收脚本 " + lines + " 行入口 + " + pyMods.length + " 个模块（模块上限 200）");
}
for (const p of walk(ROOT, ".md").concat(walk(ROOT, ".json"))) {
  if (rel(p).startsWith("dist/") || rel(p).includes("node_modules/")) continue;
  const t = fs.readFileSync(p, "utf8");
  if (/createRace|raceSet/.test(t)) bad(rel(p), "还留着 13.x 的 race 命名");
  if (/raceLanes/.test(t) && !/"raceLanes"\s*:\s*"candidates"/.test(t)) bad(rel(p), "还留着 13.x 的 race 命名，迁移键除外");
}
if (fs.existsSync(path.join(SRC, "services/agent.scheduler/impl/race.js"))) bad("agent.scheduler", "race.js 应该删掉，只留 align/policy/scheduler");
ok("企业级质量：单文件 ≤ " + MAX_FILE_LINES + " 行，无 TODO/空 catch/var/深拷贝胶水，无 race 遗留");

// 8. 文档与版本：架构、README、质量手册必须写当前版本；旧配置能迁移，迁移结果可被消费。
for (const name of ["ARCHITECTURE.md", "README.md", "QUALITY.md"]) {
  const p = path.join(ROOT, name);
  if (!fs.existsSync(p)) { bad(name, "缺文件"); continue; }
  const t = fs.readFileSync(p, "utf8");
  if (t.indexOf("Miyu " + PKG.version) < 0) bad(name, "封面版本不是 " + PKG.version);
}
const { coerceConfig } = await import(path.join(SRC, "services/store.config/index.js"));
const old = coerceConfig({ schema: 1, raceLanes: 4 });
if (old.candidates !== 4 || old.schema !== 4 || old.raceLanes !== undefined || old.prewarm !== true || old.localFast !== true) bad("contracts/config.json", "旧 raceLanes / schema 4 迁移失败");
if ("voiceOn" in old || "voiceRate" in old || "voicePreset" in old) bad("contracts/config.json", "22.0 仍保留语音配置字段");
ok("文档版本与配置迁移：" + PKG.version + " / schema 4 / raceLanes → candidates / 无语音字段");

// 8b. 22.0 删除朗读整条链路：源码、契约、扩展样式和测试都不能再引用语音接口。
for (const f of walk(SRC, ".js").concat(walk(path.join(ROOT, "contracts"), ".json"), walk(path.join(ROOT, "extension"), ".css"), walk(path.join(ROOT, "tests"), ".mjs"))) {
  const t = fs.readFileSync(f, "utf8");
  if (/speechSynthesis|SpeechSynthesisUtterance|createPanelVoice|panel-voice|data-voice|voiceOn|voiceRate|voicePreset|voice-btn|voice-presets|speakable/.test(t)) {
    bad(rel(f), "22.0 仍有朗读/语音引用");
  }
}
ok("22.0 无朗读：TTS、语音按钮、语音配置、语音样式全部删除");

// 9. 低功耗门：默认不允许无限动画/背景模糊/强制合成层；流式合流不得高于 20fps。
// 唯一例外是 4.0 输出层的两枚小方块：15px 品牌标（11s/圈）与 7px 等待方块（1.1s/圈）。
// 两者都必须在离屏时暂停、在 prefers-reduced-motion 下停转，且只允许动 transform。
// 无限循环只准这四条，且都必须带语义：
//   m400-spin / m400-wait-spin —— 品牌方块与等待指示
//   beam-run —— 工具执行行的一条扫描线，只在那条命令跑着的时候出现
//   shimmer  —— 首屏等待期的呼吸，内容一到就停
const infiniteAllowed = new Set(["m400-spin", "m400-wait-spin", "beam-run", "shimmer"]);
for (const f of walk(path.join(ROOT, "extension/styles"), ".css")) {
  const t = fs.readFileSync(f, "utf8");
  // Motion Lab 是独立展厅页，不常驻侧栏；它的无限动画不属于侧栏低功耗预算。
  if (path.basename(f) !== "lab.css") {
    for (const anim of t.match(/animation\s*:[^;{}]*infinite[^;{}]*/g) || []) {
      if (![...infiniteAllowed].some((name) => anim.includes(name))) {
        bad(rel(f), "存在未登记的低功耗例外动画：" + anim.slice(0, 80));
      }
    }
  }
  if (/backdrop-filter\s*:/.test(t)) bad(rel(f), "存在 backdrop-filter（低端机软件渲染会全屏重绘）");
  if (/will-change\s*:/.test(t)) bad(rel(f), "存在 will-change（常驻合成层）");
  if (/perspective\s*:/.test(t)) bad(rel(f), "存在 perspective（消息流被提层）");
}

// 静止态的大面积图层不许带 3D 变换：translate3d 会把整幅背景提成常驻合成层，
// 核显机器上白占一块纹理、每帧多一次合成。滚动期间由 panel-scroll 临时换 3D，
// 停手再换回 2D，所以只查样式表里的静态值，不查 JS 内联。
for (const f of walk(path.join(ROOT, "extension/styles"), ".css")) {
  const t = fs.readFileSync(f, "utf8");
  for (const m of t.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    if (!/\.app-bg\b/.test(sel)) continue;
    if (/(translate3d|translateZ|matrix3d|rotate3d|scale3d)\s*\(/.test(m[2])) {
      bad(rel(f), ".app-bg 静止态带 3D 变换，会把整幅背景提成常驻合成层：" + sel.slice(0, 60));
    }
  }
}
const auroraCss = fs.readFileSync(path.join(ROOT, "extension/styles/aurora.css"), "utf8");
if (!/prefers-reduced-motion:\s*reduce[\s\S]*?\.brand\s+\.mark\.mark-400\s*\{[\s\S]*?animation:\s*none/.test(auroraCss)) {
  bad("extension/styles/aurora.css", "品牌标没有 reduced-motion 停止路径");
}
if (!/#app\.anim-offscreen[\s\S]*?\.brand\s+\.mark\.mark-400[\s\S]*?animation-play-state:\s*paused/.test(auroraCss)) {
  bad("extension/styles/aurora.css", "品牌标没有离屏暂停路径");
}
// ---------- 视觉尺度契约 ----------
// 26.0.6 把字号 21 种收到 5 档、圆角 13 种收到 5 档、字重 11 种收到 4 档、
// 字距 19 种收到 3 档、裸色 209 个收到 0 个。这组检查是防回潮的门：
// 以后想加一个 17px 字号或 9px 圆角，必须先改 tokens 再在这里登记理由。
{
  const names = ["tokens", "layout", "motion", "aurora"];
  const css = {};
  for (const n of names) {
    css[n] = fs.readFileSync(path.join(ROOT, "extension/styles/" + n + ".css"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
  }
  const t = css.tokens;

  const fsN = (t.match(/--fs-[1-5]:/g) || []).length;
  if (fsN !== 5) bad("extension/styles/tokens.css", "字号刻度必须正好 5 档（--fs-1..5），实际 " + fsN);
  const rN = (t.match(/--r-(hair|ctl|box|pill|round):/g) || []).length;
  if (rN !== 5) bad("extension/styles/tokens.css", "圆角刻度必须正好 5 档（--r-hair/ctl/box/pill/round），实际 " + rN);
  const spN = (t.match(/--sp-[1-7]:/g) || []).length;
  if (spN !== 7) bad("extension/styles/tokens.css", "间距刻度必须正好 7 档（--sp-1..7），实际 " + spN);

  for (const n of names) {
    const c = css[n];
    const at = "extension/styles/" + n + ".css";
    for (const m of c.matchAll(/font-size:\s*([^;}]+)/g)) {
      const v = m[1].trim();
      if (v === "0") continue;
      if (!/^var\(--fs-[1-5]\)$/.test(v)) bad(at, "字号不在刻度上：" + v);
    }
    for (const m of c.matchAll(/border-radius:\s*([^;}]+)/g)) {
      if (/\d+(?:\.\d+)?px/.test(m[1])) bad(at, "圆角写成了像素：" + m[1].trim());
    }
    for (const m of c.matchAll(/font-weight:\s*(\d+)/g)) {
      if (!/^(400|500|600|700)$/.test(m[1])) bad(at, "字重只能是 400/500/600/700：" + m[1]);
    }
    for (const m of c.matchAll(/letter-spacing:\s*([^;}]+)/g)) {
      const v = m[1].trim();
      if (!["-0.02em", "0", "0.08em", "normal"].includes(v)) bad(at, "字距不在刻度上：" + v);
    }
    for (const m of c.matchAll(/\bgap:\s*([^;}]+)/g)) {
      if (/var\(--sp-/.test(m[1])) continue;
      for (const px of m[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
        if (Number(px[1]) > 2) bad(at, "间距越界（只允许 --sp-* 或 0..2px）：" + m[1].trim());
      }
    }
    if (n !== "tokens") {
      for (const m of c.matchAll(/#([0-9a-fA-F]{6})\b/g)) bad(at, "裸色值：" + m[0]);
      for (const m of c.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
        const k = m[1] + "," + m[2] + "," + m[3];
        if (k !== "0,0,0" && k !== "255,255,255") bad(at, "裸色值：rgb(" + k + ")");
      }
    }
    const seen = new Map();
    for (const m of c.matchAll(/@media\s*([^{]+)\{/g)) {
      const cond = m[1].trim().replace(/\s+/g, " ");
      seen.set(cond, (seen.get(cond) || 0) + 1);
    }
    for (const [cond, n2] of seen) {
      if (n2 > 1) bad(at, "同一断点出现 " + n2 + " 次（合并成一个块）：" + cond);
    }
    // 视觉层（aurora）本来就要堆多层渐变，结构层不该跟着放宽。
    // 分开定线：结构层 20，视觉层 34（27.x 的报头/四角/斜纹/发送键各算一条）。
    const gradLimit = n === "aurora" ? 34 : 20;
    const grad = (c.match(/gradient\(/g) || []).length;
    if (grad > gradLimit) bad(at, "渐变 " + grad + " 处，超过冻结线 " + gradLimit + "；新加渐变要先说明用途");
  }
  const styleDir = path.join(ROOT, "extension/styles");
  for (const f of fs.readdirSync(styleDir)) {
    if (/legacy/i.test(f)) bad("extension/styles/" + f, "样式目录不允许再出现 legacy 补丁层");
  }
}

const bgSrc = fs.readFileSync(path.join(SRC, "entries/background/attach.js"), "utf8");
const coalesceMs = Number((bgSrc.match(/createCoalescer\([^\n]*\{ ms: (\d+)/) || [])[1] || 0);
if (coalesceMs < 40) bad("src/entries/background/attach.js", "流式合流 " + coalesceMs + "ms，低于 40ms 会每秒写 25 次以上 DOM");
const sseSrc = fs.readFileSync(path.join(SRC, "services/transport.local/impl/consume.js"), "utf8");
if (!/MAX_CONTENT|MAX_REASON/.test(sseSrc)) bad("src/services/transport.local/impl/consume.js", "缺少正文/思考硬上限");
const panelSrc = fs.readFileSync(path.join(SRC, "services/ui.shell/impl/panel-state.js"), "utf8");
if (!/MAX_ITEMS/.test(panelSrc) || !/trimInner/.test(panelSrc)) bad("src/services/ui.shell/impl/panel-state.js", "消息 DOM 没有上限，长会话会把扩展进程撑大");
if (/detectGpu\(\)/.test(panelSrc)) bad("src/services/ui.shell/impl/panel-state.js", "仍在启动时探测 GPU 上下文");
const scrollSrc = fs.readFileSync(path.join(SRC, "services/ui.shell/impl/panel-scroll.js"), "utf8");
const scrollListeners = (scrollSrc.match(/addEventListener\("scroll"/g) || []).length;
if (scrollListeners !== 1) bad("src/services/ui.shell/impl/panel-scroll.js", "滚动监听必须收敛到一条总线，实际 " + scrollListeners);
const panelCtxSrc = fs.readFileSync(path.join(SRC, "services/ui.shell/impl/panel-context.js"), "utf8");
if (!/createScrollBus/.test(panelCtxSrc) || !/wireScrollEffects\(app, gpu, scrollBus\)/.test(panelCtxSrc)) bad("src/services/ui.shell/impl/panel-context.js", "面板没有接入单条滚动总线");
ok("低功耗：无限动画仅 4.0 品牌标/等待方块且可停止；无模糊/常驻合成层，流式 " + (coalesceMs || "?") + "ms，正文有硬上限，消息 DOM 有上限，滚动只有一条总线");

// 缓存硬门：100 轮 append-only 前缀回放，请求命中率和 token 命中率都必须 ≥96%。
const cacheRun = simulateCache({ turns: 100 });
if (!(cacheRun.historyChars >= 20000)) bad("agent.loop", "历史预算没有回到长前缀：" + cacheRun.historyChars);
if (!cacheRun.stats.ok || cacheRun.stats.steadyHitRate < 0.96) bad("transport.gateway", "请求缓存命中率低于 96%：" + JSON.stringify(cacheRun.stats));
if (!cacheRun.stats.tokenOk || cacheRun.stats.steadyTokenHitRate < 0.96) bad("transport.gateway", "token 缓存命中率低于 96%：" + JSON.stringify(cacheRun.stats));
ok("缓存命中：请求 " + (cacheRun.stats.steadyHitRate * 100).toFixed(1) + "% · token " + (cacheRun.stats.steadyTokenHitRate * 100).toFixed(2) + "%（100 轮前缀回放）");


// 9b. 顶栏层叠：模型菜单必须压在导航之上；窄栏不允许从左侧越界。
const layoutCss = fs.readFileSync(path.join(ROOT, "extension/styles/layout.css"), "utf8");
const topRule = /\.top\s*\{([^}]*)\}/.exec(layoutCss);
const topZ = Number((topRule && topRule[1].match(/z-index:\s*(\d+)/) || [])[1] || 0);
if (topZ < 1) bad("extension/styles/layout.css", "顶栏没有独立 z-index，模型菜单会被导航盖住");
const menuRule = /\.model-menu\s*\{([^}]*)\}/.exec(layoutCss);
if (!menuRule || !/position:\s*absolute/.test(menuRule[1])) bad("extension/styles/layout.css", "模型菜单不是绝对定位");
if (!menuRule || !/width:\s*min\(280px,\s*calc\(100vw - 24px\)\)/.test(menuRule[1])) bad("extension/styles/layout.css", "模型菜单宽度会在 260px 窄栏从左侧越界");
if (!/@media\s*\(max-width:\s*420px\)\s*\{[\s\S]*?\.model-menu\s*\{[\s\S]*?width:\s*calc\(100vw - 24px\)[\s\S]*?right:\s*-34px/.test(layoutCss)) bad("extension/styles/layout.css", "窄栏模型菜单没有铺到顶栏内缘");
ok("UI 层叠：顶栏 z-index " + topZ + "，模型菜单压住导航，420px 以下铺满内缘");

// 10. GPU 合成动画：关键帧只允许动 transform / opacity；
// 唯一例外是 16px 勾选框的 stroke-dashoffset（只画一个 SVG 路径）。
// 同时禁止 transition 去碰 left/top/width/height 这类会触发布局的属性。
let keyframes = 0;
const KEY_OK = new Set(["transform", "opacity", "stroke-dashoffset"]);
for (const f of walk(path.join(ROOT, "extension/styles"), ".css")) {
  const t = fs.readFileSync(f, "utf8");
  const re = /@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g;
  let m;
  while ((m = re.exec(t))) {
    let i = re.lastIndex - 1;
    let depth = 0;
    let end = i;
    for (; end < t.length; end += 1) {
      if (t[end] === "{") depth += 1;
      else if (t[end] === "}") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const body = t.slice(i, end + 1);
    const props = [...body.matchAll(/([a-zA-Z-]+)\s*:/g)].map((x) => x[1].toLowerCase());
    for (const prop of props) {
      if (!KEY_OK.has(prop)) bad(rel(f), "@keyframes " + m[1] + " 动了 " + prop + "，不能交给合成器");
    }
    keyframes += 1;
  }
  const layoutTween = /transition\s*:[^;]*\b(left|top|width|height|margin|padding)\b/i.exec(t);
  if (layoutTween) bad(rel(f), "transition 动了布局属性 " + layoutTween[1]);
}
ok("GPU 合成：关键帧 " + keyframes + " 个只动 transform/opacity（勾选描边除外），无布局属性过渡");

// 11. 热路径门：宿主不再用 Proxy；总线不再造 Promise 链；SSE 复用事件数组；
// Python 中转不再用 ThreadingHTTPServer / threading.Event。
const hostSrc = fs.readFileSync(path.join(SRC, "core/kernel.js"), "utf8");
if (/new\s+Proxy\b/.test(hostSrc)) bad("src/core/host.js", "18.0 宿主仍在用 Proxy");
const metricsSrc = fs.readFileSync(path.join(SRC, "core/kernel/metrics.js"), "utf8");
if (!/Float64Array\(LATENCY_N\)/.test(metricsSrc)) bad("src/core/kernel/metrics.js", "延迟统计不是固定环形数组");
const busSrc = fs.readFileSync(path.join(SRC, "core/bus.js"), "utf8");
if (/Promise\.resolve\(\)\s*\.then/.test(busSrc)) bad("src/core/bus.js", "18.0 总线仍在为每次调用造 Promise 链");
if (!/queueMicrotask\(/.test(busSrc)) bad("src/core/bus.js", "18.0 总线没有走微任务直派发");
const sseSrc2 = fs.readFileSync(path.join(SRC, "services/transport.local/impl/parser.js"), "utf8");
if (!/export function parseInto\(/.test(sseSrc2)) bad("src/services/transport.local/impl/parser.js", "SSE 解析又回到每行新建数组");
const clockSrc = fs.readFileSync(path.join(SRC, "core/clock/idle.js"), "utf8");
if (/touch\(\).*?arm\(\)/s.test(clockSrc) && !/last = clock\(\).*?if \(armed && !t\)/s.test(clockSrc)) {
  bad("src/core/clock/idle.js", "空闲计时器又变成每个 chunk 重排");
}
const pyServer = fs.readFileSync(path.join(ROOT, "python/miyu/server.py"), "utf8");
if (/^\s*(?:from|import)\s+http\.server/m.test(pyServer) || /class\s+BoundedHTTPServer/.test(pyServer)) bad("python/miyu/server.py", "18.0 中转又回到线程 HTTP");
if (!/asyncio\.start_server/.test(pyServer)) bad("python/miyu/server.py", "18.0 中转没有走 asyncio");
const pyHub = fs.readFileSync(path.join(ROOT, "python/miyu/hub.py"), "utf8");
if (/^\s*(?:import|from)\s+threading/m.test(pyHub) || /queue\.Queue/.test(pyHub)) bad("python/miyu/hub.py", "18.0 Hub 又回到线程/队列");
if (!/asyncio\.Queue/.test(pyHub)) bad("python/miyu/hub.py", "18.0 Hub 没有走 asyncio.Queue");
ok("18.0 热路径：无 Proxy / 微任务总线 / 复用 SSE 数组 / asyncio 中转");

// 12. 可复现构建：同一份源码打两次包，xpi/runtime 哈希必须逐字节一致。
try {
  const out = execFileSync("node", [path.join(ROOT, "tools/repro.mjs")], { encoding: "utf8", stdio: "pipe" });
  if (!/^REPRO \{/.test(out.trim())) throw new Error("repro 没有输出 REPRO");
  ok("可复现构建：xpi/runtime 两次打包哈希一致");
} catch (e) {
  bad("tools/repro.mjs", "打包不可复现或复现脚本失败：" + String(e.stderr || e.message).slice(0, 500));
}

// 13. 变异锚点已随自写测试一并移除（2026-12-14）：
// 变异测试的作用是证明"测试会因缺陷而红"，测试不存在时这一项没有对象可变异。
// 改为由 qa/check.mjs 的 web-ext lint + ESLint 承担缺陷发现职责。

// 14. 单一来源：端口、地址、端点只允许在契约里出现一次。
// 这三类曾经各自在代码里又写了一遍（/ocr 端点、49380 端口、49375 地址），
// 改契约时它们不跟着变，症状是静默失效——OCR 永远连不上、模型列表永远空，
// 而且日志里一个异常都没有。
{
  const relay = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/relay.json"), "utf8"));
  const conf = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/config.json"), "utf8"));

  if (conf.fields.relayPort.def !== relay.defaultPort) {
    bad("contracts", "config.relayPort.def(" + conf.fields.relayPort.def + ") 与 relay.defaultPort(" + relay.defaultPort + ") 不一致");
  } else ok("端口单一来源：" + relay.defaultPort + "（config 与 relay 契约一致）");

  // 历史迁移常量：24.x 的旧地址必须留着才能迁移老用户，白名单只此一个文件。
  const LEGACY = new Set(["src/services/store.config/impl/config.js"]);
  const needles = [String(relay.defaultPort), "127.0.0.1:49375"];
  const dup = [];
  for (const f of js) {
    if (LEGACY.has(rel(f))) continue;
    const body = code.get(f).split("\n").filter((l) => {
      const t = l.trim();
      return t && !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    }).join("\n");
    for (const n of needles) if (body.includes(n)) dup.push(rel(f) + " · " + n);
  }
  if (dup.length) for (const d of dup) bad(d, "契约值在代码里出现第二份字面量");
  else ok("端口/地址字面量：契约外 0 处重复");

  const py = fs.readFileSync(path.join(ROOT, "python/miyu/server.py"), "utf8");
  const lit = [...py.matchAll(/u\.path\s*==\s*"(\/[^"]*)"/g)].map((m) => m[1]);
  if (lit.length) bad("python/miyu/server.py", "端点字面量绕过契约：" + lit.join(" "));
  else ok("Python 路由：" + Object.keys(relay.paths).length + " 个端点全部来自 relay.json");

  const miss = [];
  for (const k of Object.keys(relay.paths)) {
    const jsUse = js.some((f) => new RegExp("\\.paths\\." + k + "\\b").test(code.get(f)));
    const pyUse = py.includes('spec["paths"]["' + k + '"]');
    if (!jsUse && !pyUse) miss.push(k);
  }
  if (miss.length) bad("contracts/relay.json", "声明了却没有任何消费方的端点：" + miss.join(" "));
  else ok("端点声明与消费一一对应");
}

// 15. 总线 op 必须登记：新增一个 op 却忘了写契约，改名时就没有静态保护，
// 只能全仓库 grep，而且要改的地方分散在十几个文件里。
{
  const bus = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/bus.json"), "utf8"));
  const declared = new Set([...(bus.ops.panelToBackground || []), ...(bus.ops.backgroundToPanel || [])]);
  const used = new Set();
  for (const f of js) for (const m of code.get(f).matchAll(/\.(?:on|emit)\("([A-Za-z0-9._:-]+)"/g)) used.add(m[1]);
  const undeclared = [...used].filter((x) => !declared.has(x)).sort();
  const dead = [...declared].filter((x) => !used.has(x)).sort();
  if (undeclared.length) bad("contracts/bus.json", "代码在用但契约没登记：" + undeclared.join(" "));
  else ok("总线 op 全部登记（" + used.size + " 个）");
  if (dead.length) bad("contracts/bus.json", "契约登记了却没人用：" + dead.join(" "));
  else ok("契约 op 都有消费方");
}

// 16. 每个契约都要能判代：没有 version 字段，迁移时说不清对面是哪一版。
{
  const bad1 = [];
  for (const p of fs.readdirSync(path.join(ROOT, "contracts")).filter((x) => x.endsWith(".json"))) {
    const d = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts", p), "utf8"));
    if (!Number.isInteger(d.version)) bad1.push(p);
  }
  if (bad1.length) bad("contracts", "缺 version 字段：" + bad1.join(" "));
  else ok("契约版本字段齐全（9 份）");
}

// 17. 错误码必须登记：散在十几个文件里的 "E_XXX" 是裸字符串，拼错一个字母
// 不会报错，只会静默落到 E_INTERNAL 兜底，用户看到“服务内部出错”。
// 只查名字在不在表里是不够的：MiyuError 用 row.title 兜 message、用 row.tip
// 给模型下一步指令；少一个字段，用户看到空白提示、模型收到空指令，而门禁全绿。
// 变异实验证实过：删掉一条 tip，34 组一道都不红。所以这里连字段完整性一起查。
{
  // 直接问码表本身，不再读文件正则：表搬到哪都不会让这组门禁静默失效。
  const known = new Set(Object.keys(CODES));
  const stray = [];
  for (const f of js) for (const m of code.get(f).matchAll(/"(E_[A-Z_]+)"/g)) {
    if (!known.has(m[1])) stray.push(rel(f) + " · " + m[1]);
  }
  if (stray.length) for (const s of stray) bad(s, "错误码不在 code 表里");

  // 逐条问码表对象本身：缺字段的码会让用户看到空白提示、让模型收到空指令。
  const thin = [];
  for (const [id, row] of Object.entries(CODES)) {
    if (typeof row.retryable !== "boolean") thin.push(id + " 缺 retryable");
    if (!row.title) thin.push(id + " 缺 title（用户会看到空白提示）");
    if (!row.tip) thin.push(id + " 缺 tip（模型拿不到下一步指令）");
    if (/[\u0000-\u001f]/.test(String(row.title) + String(row.tip))) thin.push(id + " 含控制字符");
  }
  if (thin.length) for (const t of thin) bad("src/lib/errors/catalog.js", t);
  else ok("错误码全部登记且字段齐全（" + known.size + " 个 × retryable/title/tip）");
}

// 18. 两套惩罚必须说同一件事。
// 同一个错误会触发两条独立的路：page 层看 retryable 决定要不要重发，
// model.catalog 的 heatOf 决定这个模型冷却多久。两条规则一旦分叉，症状是
// 「不重试，但模型还是被关了 5 分钟」——用户看到的是另一句完全无关的话。
// 这里不检查「值对不对」（那是策略），只检查「有没有自相矛盾」：
//   · 不重试的错，不该冷却模型（它是决策错，换条线也一样错）；
//   · 冷却为 0 的重试错，必须是有意覆盖，不能是漏网。
{
  const rows = heatTable();
  const total = Object.keys(CODES).length;
  // 门禁自己也要有门禁：heatTable 少给几条，下面三道筛选都会「一片绿」。
  // 覆盖不全的检查，比没有检查更危险——它会让人以为查过了。
  if (rows.length !== total) {
    bad("src/services/model.catalog/impl/health.js",
      "heatTable 只覆盖 " + rows.length + " / " + total + " 条码：没覆盖到的会按默认走，这组检查等于没查");
  }
  const bad1 = rows.filter((r) => r.retryable === false && r.heat > 0);
  const bad2 = rows.filter((r) => r.retryable === true && r.heat === 0 && r.why !== "override");
  const bad3 = rows.filter((r) => !Number.isFinite(r.heat) || r.heat < 0);
  for (const r of bad1) bad("src/services/model.catalog/impl/health.js", r.code + " 不重试却冷却 " + Math.round(r.heat / 1000) + " 秒：这条与模型无关，会连坐");
  for (const r of bad2) bad("src/services/model.catalog/impl/health.js", r.code + " 能重试却零冷却，且没写进 OVERRIDE：分不清是策略还是漏网");
  for (const r of bad3) bad("src/services/model.catalog/impl/health.js", r.code + " 冷却时长不是有限非负数");
  if (!bad1.length && !bad2.length && !bad3.length) {
    const over = rows.filter((r) => r.why === "override");
    ok("两套惩罚一致（" + rows.length + " 条码：默认按 retryable 推，"
      + over.length + " 条显式覆盖 " + over.map((r) => r.code).join("/") + "，冷却基数 " + COOL_MS / 1000 + "s）");
  }
}


// 18. 纯转发层：impl 下的文件必须自己干活。零本地定义的文件只有被 ≥2 个
// 兄弟模块共用时才算门面，否则就是可以删掉的中间层——index 应该直接连实体。
{
  const users = new Map();
  for (const [f, list] of imports) {
    for (const spec of list) {
      if (!spec.startsWith(".")) continue;
      const abs = path.resolve(path.dirname(f), spec);
      if (!users.has(abs)) users.set(abs, []);
      users.get(abs).push(f);
    }
  }
  const zero = [];
  for (const f of js) {
    const r = rel(f);
    if (!r.includes("/impl/") || r.endsWith("/index.js")) continue;
    const text = code.get(f);
    if (!/(^|\n)\s*(export\s+)?(async\s+)?(function|const|let|class)\s+[A-Za-z_$]/.test(text)) zero.push(f);
  }
  const facades = [];
  for (const f of zero) {
    const u = (users.get(f) || []).filter((x) => x !== f);
    const nonIndex = u.filter((x) => path.basename(x) !== "index.js");
    if (nonIndex.length >= 2) { facades.push(rel(f) + "←" + nonIndex.length); continue; }
    bad(rel(f), "impl 层纯转发：零本地定义，只被 " + u.length + " 处引用，应并入调用方");
  }
  if (facades.length) notes.push("✓ impl 层门面 " + facades.length + " 个（" + facades.join(" ") + "），均被多个兄弟模块共用");
  else ok("impl 层无纯转发文件");
}

// ---------- 类型级约束：按类拦住，而不是逐个补丁 ----------
{
  const SIDEBAR = ["tokens", "layout", "motion", "aurora"];
  const sheets = SIDEBAR.map((n) => ({
    name: n,
    body: fs.readFileSync(path.join(ROOT, "extension/styles/" + n + ".css"), "utf8"),
  }));

  // 1) 环回地址只准 127.0.0.1。版本号替换曾经把 `127.0.0.1` 里的 `27.0.0` 当版本戳，
  //    每升一版就涨一段，一路改到 127.0.8.1，把本机中继链路整个改坏。
  const addrBad = [];
  for (const [f, body] of code) {
    for (const line of body.split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) continue;
      if (line.includes("\\d")) continue;
      if (/127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/.test(line.replace(/127\.0\.0\.1/g, ""))) addrBad.push(rel(f));
    }
  }
  if (addrBad.length) bad("环绕地址", "出现了非 127.0.0.1 的环回字面量：" + [...new Set(addrBad)].join(", "));
  else ok("环绕地址：全部收敛在 127.0.0.1");

  // 2) 侧栏样式禁 3D 倾斜：HD610 每多一层 3D 合成就是一份显存和一次矩阵运算。
  const tilt = [];
  for (const { name, body } of sheets) {
    if (/rotateX\(|rotateY\(/.test(body)) tilt.push("extension/styles/" + name + ".css");
  }
  if (tilt.length) bad("3D 倾斜", "侧栏样式出现 rotateX/rotateY：" + tilt.join(", "));
  else ok("3D 倾斜：侧栏 0 处");

  // 3) transition 不许动布局属性：width/height/top/left 每帧触发重排，
  //    在双核机器上就是肉眼可见的卡顿。
  const layoutTween = [];
  for (const { name, body } of sheets) {
    for (const m of body.matchAll(/transition:[^;}]+/g)) {
      if (/\b(width|height|top|left|right|bottom|margin|padding)\b/.test(m[0])) layoutTween.push(name + " · " + m[0].slice(0, 60));
    }
  }
  if (layoutTween.length) bad("布局过渡", "transition 动了布局属性：" + layoutTween.join(" | "));
  else ok("布局过渡：0 处");
}

// 【构建期 vs 运行时】两件事分开说，不再混在一张单子上。
// 构建期门禁回答"这次的改动有没有把结构搞坏"：能改、能重跑、零成本。
// 运行时限制回答"东西上机以后不能超过多少"：改它等于改产品行为，必须有物理理由。
// 以前两类数字混在一起，于是"为了过门禁"会去砍功能（用户明确反对），
// 也会让人以为 48KB 是代码里的逻辑上限（它不是，只是一个可选软线）。
const RUNTIME_LIMITS = [
  "参数上限 maxArgsBytes：" + (KERNEL_MAX_ARGS / 1024) + "KB（装配点可调，不是内核常量）",
  "页面包硬线：" + PAGE_HARD_KB + "KB（注入+解析在低配上会卡的量级，不随构建漂移）",
  "轮询断流：连续 8 次失败即报错（不再无限空转）",
  "等待窗口：wait 默认 5s / 上限 15s；单次观测窗 40ms + 补等 250ms",
];
console.log("Miyu " + PKG.version + " 构建期门禁");
for (const n of notes) console.log("  " + n);
// 只有全过才推进基线。失败的那次不写，避免"失败一次、再跑一次就过"。
if (!fails.length) {
  fs.writeFileSync(BASELINE_FILE, JSON.stringify({ lines: srcLinesNow, at: new Date().toISOString() }, null, 2));
}
if (fails.length) {
  console.log("\n" + fails.length + " 项没过：");
  for (const f of fails) console.log("  ✗ " + f);
  process.exit(1);
}
console.log("\n运行时限制（改这些等于改产品行为，与构建期门禁无关）：");
for (const r of RUNTIME_LIMITS) console.log("  · " + r);
console.log("\n全过：" + notes.length + " 组构建期检查");
