// 闸门回归：证明 auto 任务不再抹掉确认，以及内网 fetch / 脱敏 / 字节口径。
// 跑法：node qa/gate-check.mjs
import assert from "node:assert";
import { checkRisk } from "../src/services/tool.executor/impl/executor/guards.js";
import { TOOLS } from "../src/lib/tools/definitions.js";
import { argsBytes, utf8Bytes } from "../src/core/kernel/metrics.js";
import { brief } from "../src/lib/text.js";

const registry = { effectOf: () => "write" };
const auto = { auto: true, mode: "act", goal: "点一下搜索" };

async function asked(toolName, args, task, extra) {
  const t = TOOLS[toolName];
  let hit = 0;
  const o = {
    registry: { effectOf: () => t.effect || "write" },
    confirm: async () => { hit += 1; return true; },
  };
  const remember = () => {};
  try {
    await checkRisk(o, Object.assign({ task }, extra || {}), toolName, args, t, {}, remember);
  } catch (e) {
    return { hit, code: e.code || "" };
  }
  return { hit, code: "" };
}

// 1. auto 任务里 paste 必须问
assert.equal((await asked("browser_act", { action: "paste", idx: 1 }, auto)).hit, 1, "auto 下 paste 被跳过了");

// 2. auto 任务里关当前页必须问
assert.equal((await asked("browser_act", { action: "close_tab", id: 3 }, auto, { activeId: 3 })).hit, 1, "auto 下 close_tab 被跳过了");

// 3. eval 已从工具表移除；auto 任务里读 cookie 必须问
assert.equal(TOOLS.browser_eval, undefined, "browser_eval 不应该还在工具表里");
assert.equal((await asked("browser_storage", { action: "get", area: "cookie", key: "sid" }, auto)).hit, 1, "auto 下 cookie 读取被跳过了");

// 4. auto 任务里清空书签必须问
assert.equal((await asked("browser_data", { kind: "history", action: "clear" }, auto)).hit, 1, "auto 下 历史清空 被跳过了");

// 5. 下载后 open 必须问
assert.equal((await asked("browser_data", { kind: "downloads", action: "open", id: 7 }, auto)).hit, 1, "downloads open 没问");

// 6. 读历史必须问
assert.equal((await asked("browser_data", { kind: "history", action: "list", limit: 50 }, auto)).hit, 1, "历史读取没问");

// 7. 只有显式 autoOk: true 才能免——这里临时造一件工具验证机制本身没被焊死
{
  const fake = { effect: "write", risk: () => ({ confirm: true, autoOk: true, text: "x" }) };
  let hit = 0;
  const o = { registry, confirm: async () => { hit += 1; return true; } };
  await checkRisk(o, { task: auto }, "fake", {}, fake, {}, () => {});
  assert.equal(hit, 0, "autoOk: true 应该免确认");
}

// 8. 内网 / 元数据地址被 fetch 拦下，公网放行
for (const url of ["http://127.0.0.1:49380/status", "http://localhost:8080", "http://169.254.169.254/latest", "http://192.168.1.1", "http://[::1]:80"]) {
  const r = await asked("browser_fetch", { url }, auto);
  assert.equal(r.code, "E_TOOL_BLOCKED", "没拦住 " + url);
}
assert.equal((await asked("browser_fetch", { url: "https://example.com" }, auto)).code, "", "公网地址被误拦");

// 9. 字节口径按 UTF-8
assert.equal(utf8Bytes("中"), 3);
assert.equal(argsBytes(["中".repeat(1000)]), 3000);

// 10. 敏感参数不落历史
const masked = brief({ idx: 3, text: "hunter2" }, 200, ["text"]);
assert.ok(!masked.includes("hunter2"), "密码进了历史：" + masked);

console.log("闸门回归 10 项全过");
