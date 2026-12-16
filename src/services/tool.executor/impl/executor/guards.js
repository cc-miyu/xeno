import { fail, isMiyu } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";
import { validate, brief } from "../../../../lib/index.js";
import { negatedDanger } from "../../../../lib/intent/index.js";
import { effectAllowed } from "../../../../lib/tools/index.js";

export function deny(remember, base, code, message, opts, args) {
  const e = fail(code, Object.assign({ message }, opts || {}));
  remember(Object.assign(base, { code: e.code, message: e.message, ...(args !== undefined ? { args: brief(args) } : {}) }));
  throw e;
}

export function resolveTool(registry, name) {
  const cn = registry.canonical(name);
  return { cn, t: registry.toolOf(cn) };
}

export function validateArgs(t, cn, rawArgs, base, remember) {
  try {
    return validate(t.args || {}, rawArgs);
  } catch (e) {
    const err = isMiyu(e) ? e : coerce(e, "E_TOOL_ARGS");
    // name 必须留着 MiyuError，工具名放 tool；改 name 会让下游 isMiyu() 失判。
    err.tool = cn;
    remember(Object.assign(base, { code: err.code, message: err.message, args: brief(rawArgs || {}, 200, t.secretArgs) }));
    throw err;
  }
}

export function checkRoute(ctx, cn, args, base, remember) {
  // 执行端兜底：就算上游漏了 allowlist，也不让未下发的命令跑进来。
  const trace = ctx.trace || null;
  if (trace && trace.strict && Array.isArray(trace.allowed) && !trace.allowed.includes(cn)) {
    deny(remember, base, "E_TOOL_ROUTE", "本轮候选没有 " + cn + "；可用：" + trace.allowed.join(" / "), { name: cn, stage: "选工具" }, args);
  }
}

export function checkEffect(registry, ctx, cn, args, t, base, remember) {
  // 没有 task 时不需要算 action 级 effect；模式门只在 task 存在时生效。
  let effect = t.effect || "";
  if (ctx.task) effect = typeof registry.effectOf === "function" ? registry.effectOf(cn, args, t) : effect;
  const allowed = ctx.task ? effectAllowed(ctx.task.mode, cn, effect) : true;
  if (ctx.task && !allowed) {
    deny(remember, base, "E_TOOL_EFFECT", "当前是" + ctx.task.mode + "模式，不执行 " + effect + " 操作 " + cn
      + "。要改页面/剪贴板/存储，请明确说成动作，我再走 act。", { name: cn, stage: "闸门" }, args);
  }
}

// 默认要确认。auto 只放行工具自己显式标了 autoOk: true 的确认项。
// 以前这里是反的：除 privacyOf 三类之外全抹掉，于是 paste 写剪贴板、
// 关当前页、书签清空、下载后 open 全都不问。名单只能有一份，
// 而且默认必须是“问”，否则每加一个 confirm 就等于给自己开一个后门。

// ── 写操作分档：安全 / 需确认 / 禁止 ──────────────────────────────────────
// 判据不是“某个词命中就危险”，是几个独立信号叠加。每个信号只回答一件事，
// 互不干扰：目标名字里是不是高危动作、代码会不会把数据发出去。
//   0 个信号 → 安全
//   1 个信号 → 问一句
//   2 个以上 → 不做（两个独立的高危信号同时出现，不是误报能解释的）
// 只看定位描述和目标，不看用户要填的文字：往普通框里填“密码”两个字不是危险动作。
const STRONG = /(删除|删掉|清空|注销|解绑|退款|支付|付款|购买|下单|转账|提现|格式化|销毁|覆盖|彻底|卸载)/;
const EXFIL = /(fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|\.src\s*=)/;

// 信号只有来源不同的才算两个：同一个正则命中两次仍然是一个信号。
export function writeSignals(cn, args, effect) {
  if (effect !== "write" && effect !== "destructive") return [];
  const target = String(args.by_text || args.selector || args.role || "");
  const code = String(args.code || "");
  const out = [];
  if (STRONG.test(target)) out.push("目标是高危动作（" + target.slice(0, 30) + "）");
  if (EXFIL.test(code)) out.push("这段代码会把数据发出去");
  return out;
}

function tierOf(signals) {
  if (signals.length >= 2) return { block: "E_TOOL_FAIL", text: "这一步同时做了 " + signals.join(" 且 ") + "，不做" };
  if (signals.length === 1) return { confirm: true, policy: "signal", text: signals[0] + "，先确认" };
  return null;
}

export async function checkRisk(o, ctx, cn, args, t, base, remember) {
  let v = typeof t.risk === "function" ? t.risk(args, ctx) : null;
  if (v && v.block) deny(remember, base, v.block, v.text, { name: cn, stage: "闸门" }, args);
  const eff = typeof o.registry.effectOf === "function" ? o.registry.effectOf(cn, args, t) : (t.effect || "");
  // 工具没申报风险时，用信号叠加兜一层：这一步本身会写页面吗、目标名字是不是高危动作。
  if (!v || !v.confirm) v = tierOf(writeSignals(cn, args, eff)) || v;
  // 信号叠加可能直接给出“禁止”，这一步要在拿到确认之前就拦住。
  if (v && v.block) deny(remember, base, v.block, v.text, { name: cn, stage: "闸门" }, args);
  // 整句 mode 是粗粒度、否定是局部的：“别删除这个文件，打开设置页面”整句是 act，
  // 但“删除”仍被否定。只要原句否定了危险动作，这一轮的写操作一律二次确认。
  if ((!v || !v.confirm) && (eff === "write" || eff === "destructive")) {
    const danger = negatedDanger(ctx.task ? ctx.task.goal : "");
    if (danger) v = { confirm: true, policy: "negation", text: "原句否定了「" + danger + "」，这一步却要写页面（" + cn + "），先确认" };
  }
  // 默认要确认。auto 只免“工具自己声明过 autoOk: true”的那一类——
  // 现在没有任何工具这么声明，所以 auto 下所有 confirm 都照常弹。
  if (v && v.confirm && v.autoOk === true && ctx.task && ctx.task.auto) v = null;
  if (!v || !v.confirm) return;
  if (typeof o.confirm !== "function") {
    deny(remember, base, "E_TOOL_FAIL", v.text, { name: cn, needConfirm: true, stage: "闸门" }, args);
  }
  let ok = false;
  try {
    ok = await o.confirm({ name: cn, args: brief(args, 200, t.secretArgs), text: v.text, risk: v });
  } catch (e) {
    deny(remember, base, "E_TOOL_FAIL", "确认没有完成：" + String((e && e.message) || e), { name: cn, needConfirm: true, stage: "闸门" }, args);
  }
  if (!ok) deny(remember, base, "E_CANCEL", "用户取消了这一步", { name: cn, needConfirm: true, stage: "闸门" }, args);
}
