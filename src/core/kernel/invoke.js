import { fail } from "../errors.js";
import { allowed } from "../capabilities.js";
import { argsBytes, SAMPLE_MASK, EMPTY_ARGS, nowMs, record } from "./metrics.js";
import { ensure } from "./lifecycle.js";

function checkGrant(ctx, caller, id, op) {
  const c = ctx.defs.get(caller);
  if (!c) throw fail("E_CAP_DENIED", { message: "调用方不存在：" + caller });
  if (!allowed(c, id, op)) {
    throw fail("E_CAP_DENIED", {
      message: caller + " 没有 " + id + "." + op + " 的能力",
      caller, target: id, op,
    });
  }
}

// 一个入口：查表 → 能力 → op → 字节 → 建（或复用）→ 调 → 记账。
// 没有下线、没有半开、没有退避：错了就把错抛给调用方，下一次自然重试。
// 这也是 Comlink、VS Code 的 instantiation、tapable 的做法——恢复由“再调一次”完成，
// 不靠内核里养一台状态机。
export function invoke(ctx, id, op, args, meta, caller) {
  const d = ctx.defs.get(id);
  if (!d) throw fail("E_SERVICE_OP", { message: "没有这个服务：" + id });
  if (caller !== "host" && caller !== null && caller !== undefined) checkGrant(ctx, caller, id, op);
  if (!d.ops.has(op)) throw fail("E_SERVICE_OP", { message: id + " 的清单里没有「" + op + "」", stage: "内核", service: id });
  const argv = args === undefined ? EMPTY_ARGS : (Array.isArray(args) ? args : [args]);
  // 上限是策略：内核实例启动时给，不给就当作不限（量了但不管）。
  const cap = Number(ctx.limits && ctx.limits.maxArgsBytes) || 0;
  const bytes = argv.length ? argsBytes(argv, cap) : 0;
  // 64KB 是运行时护栏（一次跨服务调用别把总线撑爆），不是代码逻辑里的常量上限：
  // 真要把大东西传过去，就换个通道——比如分片传。
  // 只说"超了"等于让人干瞪眼，所以这里同时给出口。
  if (cap && bytes > cap) {
    throw fail("E_SERVICE_OP", {
      message: id + "：" + op + " 的参数 " + bytes + " 字节，超过单次调用护栏 " + cap + " 字节。"
        + "大内容不要当参数传：拆成几次传。",
      stage: "内核", service: id,
    });
  }

  // 记账要早于建服务：create 自己抛错，也是「这个服务有一次调用没成」，
  // 不记的话 health 会显示 calls=0 / fails=0，用户明明刚看到报错。
  const s = ctx.stats.get(id);
  const timed = !!s && (s.calls === 0 || (s.calls & SAMPLE_MASK) === 0);
  const started = timed ? nowMs() : 0;
  ctx.inflight.set(id, (ctx.inflight.get(id) || 0) + 1);
  let box;
  try { box = ensure(ctx, id); }
  catch (e) { finishCall(ctx, id, started, e, timed); throw e; }
  let out;
  try { out = box.handle(op, argv, meta); }
  catch (e) { finishCall(ctx, id, started, e, timed); throw e; }
  if (out && typeof out.then === "function") {
    let settled = false;
    const done = (err) => {
      if (settled) return;
      settled = true;
      finishCall(ctx, id, started, err, timed);
    };
    return out.then((v) => { done(null); return v; }, (e) => { done(e); throw e; });
  }
  finishCall(ctx, id, started, null, timed);
  return out;
}

// 同步调用占绝大多数；把收口放到模块函数里，避免每次 invoke 都新建一个 finish 闭包。
function finishCall(ctx, id, started, err, timed) {
  ctx.inflight.set(id, Math.max(0, (ctx.inflight.get(id) || 0) - 1));
  record(ctx.stats, id, started, err, timed);
}
