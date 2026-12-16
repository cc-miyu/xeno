// qa/check.mjs --strict 不能把“工具缺失 / 配置缺失 / 解析失败”当成通过。
// 跑法：node qa/test-qa-check.mjs
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const noTools = path.join(os.tmpdir(), "xeno-no-qa-tools-" + process.pid);
const r = spawnSync(process.execPath, ["qa/check.mjs", "--strict", "--json"], {
  cwd: ROOT,
  env: { ...process.env, MIYU_QA_TOOLS: noTools },
  encoding: "utf8",
});

assert.notEqual(r.status, 0, "缺少 QA 工具时 --strict 必须非零退出");
let data;
try {
  data = JSON.parse(r.stdout || "");
} catch (e) {
  throw new Error("--strict --json 没有输出合法 JSON：" + String(r.stderr || r.stdout || e));
}
assert.ok(Array.isArray(data.failures), "JSON 必须包含 failures 数组");
for (const pattern of [/web-ext lint/, /SonarQube/, /安全规则/, /tsc/, /jscpd/, /madge/]) {
  assert.ok(data.failures.some((x) => pattern.test(String(x))), "缺少失败项：" + pattern + "；实际=" + JSON.stringify(data.failures));
}
console.log("✓ qa/check --strict 缺工具时不假通过：" + data.failures.length + " 项失败");
