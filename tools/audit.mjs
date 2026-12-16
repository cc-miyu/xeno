import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const man = JSON.parse(fs.readFileSync(path.join(ROOT, "dist/manifest.json"), "utf8"));
const fails = [];

const EXPECTED = ["tabs", "activeTab", "storage", "downloads", "history", "bookmarks", "cookies", "clipboardWrite", "webRequest", "webRequestBlocking", "<all_urls>"];
const perms = man.permissions || [];
if (man.version !== pkg.version) fails.push("manifest 版本 " + man.version + " != " + pkg.version);
if (man.manifest_version !== 2) fails.push("manifest_version 不是 2");
for (const p of perms) if (!EXPECTED.includes(p)) fails.push("多出未审计权限：" + p);
for (const p of EXPECTED) if (!perms.includes(p)) fails.push("缺少已审计权限：" + p);
if (perms.includes("clipboardRead")) fails.push("clipboardRead 未纳入 Firefox 兼容审计");

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
function walkJs(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) out.push(...walkJs(p));
    else if (name.endsWith(".js")) out.push(p);
  }
  return out;
}
const secret = [
  [/sk-[A-Za-z0-9]{20,}/, "疑似 OpenAI key"],
  [/AIza[0-9A-Za-z_-]{20,}/, "疑似 Google key"],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, "私钥"],
  [/ghp_[A-Za-z0-9]{30,}/, "疑似 GitHub token"],
];
for (const [p, label] of [["src/entries/background.js", "background"], ["src/entries/panel.js", "panel"], ["src/services/transport.gateway/impl/gateway.js", "gateway"], ["python/miyu/server.py", "server"]]) {
  const t = read(p);
  for (const [re, why] of secret) if (re.test(t)) fails.push(p + " 含" + why);
}
// 页面 eval 通道已整条移除：不再允许任何文件动态执行字符串或调用 eval。
const pages = walkJs(path.join(ROOT, "src/services/browser.page"));
const pageText = pages.map((p) => fs.readFileSync(p, "utf8")).join("\n");
if (/new (?:w\.)?Function|\beval\s*\(/.test(pageText)) fails.push("browser.page 里又出现了动态执行（eval 通道已移除）");

// 重复代码报警：同一段 ≥8 行有效代码出现在两个位置，先当结构性重复处理。
// 只扫 src；注释和空行不参与，避免把格式差异算成两套实现。
const jsFiles = walkJs(path.join(ROOT, "src"));
const repeats = new Map();
const WIN = 8;
for (const file of jsFiles) {
  const lines = read(path.relative(ROOT, file))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n");
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i].replace(/\/\/.*/, "").trim();
    if (text) rows.push({ line: i + 1, text });
  }
  for (let i = 0; i <= rows.length - WIN; i += 1) {
    const block = rows.slice(i, i + WIN);
    const text = block.map((r) => r.text).join("\n");
    if (text.length < 120) continue;
    const key = text;
    if (!repeats.has(key)) repeats.set(key, []);
    repeats.get(key).push(path.relative(ROOT, file) + ":" + block[0].line);
  }
}
for (const [text, locs] of repeats) {
  if (locs.length > 1) {
    fails.push("重复代码块 ≥" + WIN + " 行：" + locs.slice(0, 3).join(" ↔ ") + " · " + text.split("\n")[0].slice(0, 80));
  }
}

// 无界重试只允许出现在流读取/SSE 解析这类“读到 EOF 为止”的循环里；
// 业务层重试必须有 maxTries / 退避 / 取消，不能 while(true) 硬转。
const RETRY_LOOP = /while\s*\(\s*true\s*\)|for\s*\(\s*;\s*;\s*\)/;
const STREAM_LOOPS = new Set([
  "src/services/net.fetch/impl/net.js",
  "src/services/transport.local/impl/events.js",
]);
for (const file of jsFiles) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  if (STREAM_LOOPS.has(rel)) continue;
  const text = read(rel);
  const m = RETRY_LOOP.exec(text);
  if (m) {
    const line = text.slice(0, m.index).split("\n").length;
    fails.push(rel + ":" + line + " · 业务层无界重试，必须有 maxTries/退避/取消");
  }
}

let audit = { prod: "unknown", total: -1, high: -1 };
try {
  const out = execFileSync("npm", ["audit", "--omit=dev", "--json"], { cwd: ROOT, encoding: "utf8", stdio: "pipe" });
  const j = JSON.parse(out);
  audit = { prod: "ok", total: j.metadata.vulnerabilities.total, high: j.metadata.vulnerabilities.high + j.metadata.vulnerabilities.critical };
  if (audit.high > 0) fails.push("生产依赖有 high/critical 漏洞：" + audit.high);
} catch (e) {
  audit = { prod: "unavailable", total: -1, high: -1 };
}

const result = {
  version: pkg.version,
  manifest: { version: man.version, permissions: perms, persistent: !!(man.background && man.background.persistent) },
  npm: audit,
  fails,
};
console.log("AUDIT " + JSON.stringify(result));
if (fails.length) process.exit(1);
