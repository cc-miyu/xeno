// 回归：发给 UI 的 tool 开始事件 args 必须按工具声明的 secretArgs 掩码，
// 否则点开侧栏工具 chip 会看到 browser_type / browser_clip 的原文。
// 运行：node qa/test-emit-tool-secret.mjs
import { makeEmitTool } from "../src/services/agent.loop/impl/loop/helpers.js";
import * as realRegistry from "../src/lib/tools/registry.js";

let pass = 0;
let fail = 0;
const ok = (name, cond, detail) => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? "✓" : "✗"} ${name}${detail ? "\n    " + detail : ""}`);
};

// 1. 真实 registry：browser_type 的 text 被掩码，其他参数保留，原对象不被改
{
  const raw = { idx: 3, text: "s3cret!", nth: 1 };
  let seen = null;
  const emit = makeEmitTool(realRegistry);
  emit((a) => { seen = a; }, { id: "c1", name: "browser_type", args: raw });
  const shown = JSON.stringify(seen && seen.args);
  ok("browser_type text 不出现在事件里", !!seen && !shown.includes("s3cret"), shown);
  ok("掩码保留长度提示", /••••\(\d+ 字\)/.test((seen && seen.args.text) || ""), shown);
  ok("非敏感参数保留", seen && seen.args.idx === 3 && seen.args.nth === 1, shown);
  ok("原始 args 未被改动", raw.text === "s3cret!", JSON.stringify(raw));
}

// 2. browser_clip 的 text 同样掩码
{
  let seen = null;
  const emit = makeEmitTool(realRegistry);
  emit((a) => { seen = a; }, { id: "c2", name: "browser_clip", args: { action: "write", text: "clip-secret" } });
  const shown = JSON.stringify(seen && seen.args);
  ok("browser_clip text 不出现", !!seen && !shown.includes("clip-secret"), shown);
}

// 3. 没有 secretArgs 的工具原样传
{
  let seen = null;
  const emit = makeEmitTool(realRegistry);
  emit((a) => { seen = a; }, { id: "c3", name: "browser_click", args: { by_text: "提交" } });
  ok("普通工具参数原样", seen && seen.args.by_text === "提交", JSON.stringify(seen && seen.args));
}

// 4. 敏感键缺失与非对象参数不炸
{
  let seen = null;
  const emit = makeEmitTool(realRegistry);
  emit((a) => { seen = a; }, { id: "c4", name: "browser_type", args: { idx: 1 } });
  ok("缺少敏感键照常发", seen && seen.args.idx === 1, JSON.stringify(seen && seen.args));
  let seen2 = null;
  emit((a) => { seen2 = a; }, { id: "c5", name: "browser_type" });
  ok("没有 args 不炸", seen2 && seen2.id === "c5", JSON.stringify(seen2));
}

console.log(`\n${pass} 过 ${fail} 不过`);
process.exit(fail ? 1 : 0);
