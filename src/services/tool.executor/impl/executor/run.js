import { fail, isMiyu } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";
import { brief } from "../../../../lib/index.js";
import { shapeOut } from "./shape.js";
import { deny, resolveTool, validateArgs, checkRoute, checkEffect, checkRisk } from "./guards.js";

export function createRun({ o, root, remember }) {
  return async function run(name, rawArgs, ctx0) {
    const ctx = ctx0 || {};
    const t0 = Date.now();
    const { cn, t } = resolveTool(o.registry, name);
    const base = {
      name: cn || String(name || ""), at: t0, args: rawArgs || {},
      effect: (t && t.effect) || "", stateful: !!(t && t.stateful),
      concurrency: (t && t.concurrency) || (t && t.safe ? "safe" : "serial"),
      trace: ctx.trace || null,
    };
    if (!t) deny(remember, base, "E_TOOL_ARGS", "没有这件工具：" + String(name || "（空）"), { stage: "选工具" }, rawArgs || {});

    const args = validateArgs(t, cn, rawArgs, base, remember);
    const risk = !t.safe;

    const doer = o[t.run];
    if (typeof doer !== "function") {
      deny(remember, base, "E_INTERNAL", "工具「" + cn + "」没有接上执行端（" + t.run + "）", { name: cn, stage: "分发" });
    }

    // 调用方已经带着本轮 turn 时不再读 cfg、不再新建 turn。
    let turn = ctx.turn;
    const ownTurn = !turn;
    if (!turn) turn = root.turn({ turnMs: 0 });
    const b = t.budget || {};
    const asked = Number(args.timeout_ms) > 0 ? Number(args.timeout_ms) : 0;
    const hardMs = asked && b.hardMs ? Math.min(asked, b.hardMs) : (b.hardMs || 0);
    let out;
    let tabId = ctx.tabId;
    try {
      // 三道闸门放在 try 里：它们抛出的任何异常都要被下面的 coerce 包成
      // MiyuError。以前 checkRisk 在 try 外面，它的异常裸奔到内核，
      // 被当成服务级故障记进熔断计数。
      checkRoute(ctx, cn, args, base, remember);
      checkEffect(o.registry, ctx, cn, args, t, base, remember);
      await checkRisk(o, ctx, cn, args, t, base, remember);
      // 执行器是公共边界：调用方可能传“取当前页”的函数；只在这里归一成 tab id。
      // 取页失败就退回 0（让 doer 自己取当前页），保持原来的容错语义。
      if (t.tab && typeof tabId === "function") {
        try { tabId = await tabId(); } catch (e) { tabId = 0; }
      }
      out = await turn.run((signal) => doer(args, Object.assign({}, ctx, { signal, name: cn, tabId })), {
        expectMs: b.expectMs, hardMs, what: cn, stage: "执行",
      });
    } catch (e) {
      let err = isMiyu(e) ? e : coerce(e, "E_TOOL_FAIL");
      if (err.code === "E_TIMEOUT" && b.killOnTimeout) {
        try {
          // kill 必须拿这次调用已经解析好的 tab，不能把原始 ctx 里的函数
          // 再执行一次；否则用户超时前切页，会刷新错页面。
          if (typeof o.kill === "function") await o.kill(Object.assign({}, ctx, { tabId }));
        } catch (e2) { err.message = err.message + "（页面那边没杀干净）"; }
        // tool 字段携带工具名供日志/UI 分辨，name 必须留给 MiyuError：
        // 覆盖 name 会让下游 isMiyu() 全部失判，错误被 coerce 重建一次。
        err = fail("E_PAGE_HUNG", { message: err.message, tool: cn, stage: "执行", cause: err });
      }
      err.tool = cn;
      remember(Object.assign(base, { code: err.code, message: err.message, args: brief(args, 200, t.secretArgs), ms: Date.now() - t0 }));
      throw err;
    } finally {
      if (ownTurn) turn.close();
    }

    const s = shapeOut(out, args);
    // 成功路径直接复用 base，不再多造一份 row；历史里没有别的引用。
    base.code = "";
    base.ms = Date.now() - t0;
    base.args = brief(args, 200, t.secretArgs);
    base.out = s.text.slice(0, 160);
    base.risk = risk;
    remember(base);
    return { name: cn, text: s.text, hasMore: s.hasMore, cursor: s.cursor, meta: s.meta, ms: base.ms };
  };
}
