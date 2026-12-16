import { fail, wrap } from "../errors.js";
import { coerce } from "../../lib/errors/index.js";

// 建一个服务，或者复用已经建好的那个。
// 失败不留任何“永久状态”：下一次调用会重新尝试 create，这就是自愈。
export function ensure(ctx, id) {
  if (ctx.closed) throw fail("E_SERVICE_DOWN", { message: "内核已经销毁，不能继续建服务" });
  const current = ctx.built.get(id);
  if (current) return current;
  const d = ctx.defs.get(id);
  if (!d) throw fail("E_SERVICE_OP", { message: "没有这个服务：" + id });
  if (ctx.creating.has(id)) throw fail("E_SERVICE_CYCLE", { message: "依赖成环：" + Array.from(ctx.creating).join(" → ") + " → " + id });
  ctx.creating.add(id);
  try {
    for (const dep of d.manifest.requires) {
      try { ensure(ctx, dep); }
      catch (e) {
        // 依赖建不起来不拖死依赖方：它拿到的是会如实报错的端口，不是整栏起不来。
        const code = coerce(e).code;
        if (code === "E_SERVICE_CYCLE" || code === "E_SERVICE_BAD") throw e;
      }
    }
    // 白名单，不是兜底。信任度为 0 的意思就是：这里认不出这个值，就不许猜。
    // 写成 `!== "realm"` 的话，undefined、拼错的 "workr"、以后新增的隔离类型
    // 全会被当成远端——一次都建不起来，而且报的是「隔离服务不可用」，
    // 看着像环境问题，实际是清单问题。
    const iso = d.manifest.isolation;
    if (iso !== "realm" && iso !== "worker") {
      throw fail("E_SERVICE_BAD", { message: id + " 的隔离类型内核不认识：" + String(iso) });
    }
    let box;
    if (iso === "worker") {
      // 起不起来、超时多少，全由注入的 spawn 决定。内核不碰实现，
      // 但必须自己判「这是不是隔离服务」，不能靠上游保证字段齐全。
      if (!ctx.spawn) throw fail("E_WORKER_DOWN", { message: "隔离服务不可用：" + id + "（这次启动没接隔离通道）" });
      try {
        box = ctx.spawn(d, (err) => {
          ctx.log.error("worker down", { service: id, code: coerce(err).code });
          drop(ctx, id);
        });
      } catch (e) {
        throw fail("E_WORKER_DOWN", { message: "隔离服务起不来：" + id, stage: "spawn" }, e);
      }
      if (!box) throw fail("E_WORKER_DOWN", { message: "隔离服务不可用：" + id });
    } else {
      // 服务实现是最不可信的一层：它抛什么都有可能。内核不指望它是 MiyuError，
      // 收成一个带码的错再往上递；裸 Error 冒到侧栏，用户只会看到「[object Object]」。
      try { box = d.create(ctx.ctxOf(id)); }
      catch (e) { throw wrap(e, "E_INTERNAL"); }
    }
    if (!box || typeof box.handle !== "function") throw fail("E_SERVICE_BAD", { message: id + " 的 create 没有返回统一门" });
    if (!box.api || typeof box.api !== "object") throw fail("E_SERVICE_BAD", { message: id + " 的 create 没有返回 api 对象" });
    for (const op of d.manifest.provides) {
      if (!(op in box.api)) throw fail("E_SERVICE_BAD", { message: id + " 的清单声明了 " + op + "，但 api 没有实现" });
    }
    ctx.built.set(id, box);
    return box;
  } finally {
    ctx.creating.delete(id);
  }
}

// 丢掉一个盒子（Worker 崩了、重新插服务）。丢掉之后不需要“恢复”动作：
// 下一次 invoke 会重新走 ensure。
export function drop(ctx, id) {
  const box = ctx.built.get(id);
  if (!box) return;
  ctx.built.delete(id);
  try { if (typeof box.dispose === "function") box.dispose(); } catch (e) { ctx.log.warn("dispose failed", { service: id }); }
}

export async function boot(ctx) {
  if (ctx.closed) throw fail("E_SERVICE_DOWN", { message: "内核已经销毁，不能重新启动" });
  // 单个服务起不来只记日志，内核继续启动其余服务；结构错误才炸出来。
  for (const id of ctx.defs.keys()) {
    try { ensure(ctx, id); }
    catch (e) {
      const err = coerce(e);
      ctx.log.error("service boot failed", { service: id, code: err.code, message: err.message });
      if (err.code === "E_SERVICE_CYCLE" || err.code === "E_SERVICE_BAD") throw err;
    }
  }
  return true;
}

export async function waitClear(ctx, id, timeoutMs) {
  const limit = Math.max(0, Number(timeoutMs) || 2000);
  const start = Date.now();
  while ((ctx.inflight.get(id) || 0) > 0 && Date.now() - start < limit) await ctx.clock.sleep(50);
  return (ctx.inflight.get(id) || 0) === 0;
}

export function dispose(ctx) {
  if (ctx.closed) return;
  ctx.closed = true;
  for (const id of Array.from(ctx.built.keys())) {
    const box = ctx.built.get(id);
    ctx.built.delete(id);
    try {
      if (box && typeof box.cancel === "function") box.cancel("内核销毁");
      if (box && typeof box.dispose === "function") box.dispose();
    } catch (e) { ctx.log.warn("dispose failed", { service: id }); }
  }
  ctx.ports.clear();
}
