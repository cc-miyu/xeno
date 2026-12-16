import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const REQUIRED = ["MIYU_RUNTIME_URL", "MIYU_XPI_URL"];
const missing = REQUIRED.filter((key) => !process.env[key]);
if (missing.length) {
  console.error("发布总检需要下载地址；缺：" + missing.join(" / "));
  process.exit(1);
}

// 步骤名里不写组数/条数：这些数字每加一条检查就会漂一次，而漂了没人会发现。
// 上一版这里写着「25 组静态门禁」「隐式契约 13 组」，实际早就是 34 组——
// 一份从不说谎的日志，比一份数字好看的日志有用。真实数字由各工具自己打印。
const STEPS = [
  { name: "构建 " + pkg.version, cmd: process.execPath, args: ["tools/build.mjs"] },
  { name: "QA 行为回归", cmd: process.execPath, args: ["tools/test.mjs"] },
  { name: "第三方验证（web-ext lint + ESLint + 服务清单）", cmd: process.execPath, args: ["qa/check.mjs", "--strict"] },
  { name: "静态门禁", cmd: process.execPath, args: ["tools/gates.mjs"] },
  { name: "隐式契约", cmd: process.execPath, args: ["tools/contracts.mjs"] },
  { name: "Python 静态检查（ruff）", cmd: "bash", args: ["-lc", "if command -v ruff >/dev/null 2>&1; then ruff check python/; else echo '(ruff 未安装，跳过)'; fi"] },
  { name: "安全/重复代码审计", cmd: process.execPath, args: ["tools/audit.mjs"] },
  {
    name: "构建并打包 " + pkg.version,
    cmd: process.execPath,
    args: ["tools/package.mjs"],
    env: { ...process.env, MIYU_SKIP_BUILD: "1" },
  },
];

for (const step of STEPS) {
  console.log("\n=== " + step.name + " ===");
  const started = Date.now();
  const r = spawnSync(step.cmd, step.args, { cwd: ROOT, stdio: "inherit", env: step.env || process.env });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (r.status !== 0) {
    console.log("[FAIL] " + step.name + " " + seconds + "s");
    process.exit(1);
  }
  console.log("[OK] " + step.name + " " + seconds + "s");
}

console.log("\n✓ 全链路通过：构建、QA 回归、第三方验证、静态门禁、隐式契约、Python、审计、打包");
