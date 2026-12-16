import { validate } from "../../../../lib/index.js";
import * as control from "../control.js";
import { planRoute } from "../route.plan.js";

// 本地快路径：用户直接说“miyu read”或“打开百度”时，不调模型，直接执行。
// 这一层只认说得死的确定句式，认不出就返回空、交给模型，不做语义猜测。
function literalCommandOf(text, registry) {
  const s = String(text || "").trim();
  if (!s || s.includes("\n")) return "";
  const p = registry.normalizeCall("miyu", { cmd: s });
  const t = p.error ? null : registry.toolOf(p.name);
  if (!t) return "";
  try { validate(t.args, p.args); } catch (e) { return ""; }
  return (p.name === "browser_open" || p.name === "browser_fetch") && s.split(/\s+/).length > 2 ? "" : s;
}

export function commandLineOf(text, registry, intent) {
  return intent.resolveCommand(text, (line) => literalCommandOf(line, registry));
}

// 挂不挂工具只由设置决定，不再用 232 分支的正则猜这句话想干嘛。
// 模式固定 act：18 个工具全给，真正的闸门在执行器的 effect 表和隐私确认。
// 之前那套判据在 44 条真实句式上把 34% 的挂工具、45% 的模式判错，
// 而且误判会顺着 effect 表把正确的工具砍掉（“往下翻三屏”拿不到 scroll）。
export function resolveTask(userText, cfg, registry) {
  const needTools = !!(cfg && cfg.toolMode !== "off");
  const modeHint = needTools ? "act" : "chat";
  const route = control.routeOf(needTools, modeHint);
  const plan = planRoute(cfg, registry);
  const task = control.createTask(userText, Object.assign({}, route, plan), Date.now());
  return { needTools, modeHint, route, commandRoute: null, plan, task };
}