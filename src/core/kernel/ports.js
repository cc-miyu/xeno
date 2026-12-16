import { fail } from "../errors.js";

// 一种视图，两种用法：不传 ops 是宿主视图（看得到全部 op），传 ops 是按 grants
// 过滤的服务端口。两边共用同一份缓存和同一个闭包，不再各写一套 getter——
// 之前端口每次取属性都新建函数，facade 却缓存，行为对不上。
export function facadeOf(ctx, id) {
  return view(ctx, id, null, "host→" + id, undefined);
}

export function portOf(ctx, caller, target) {
  if (caller === "host") return facadeOf(ctx, target);
  const c = ctx.defs.get(caller);
  if (!c) throw fail("E_CAP_DENIED", { message: "调用方不存在：" + caller });
  const ops = c.manifest.grants[target];
  if (!ops) throw fail("E_CAP_DENIED", { message: caller + " 没有 " + target + " 的能力表" });
  return view(ctx, target, ops, caller + "→" + target, caller);
}

function view(ctx, id, ops, key, caller) {
  if (ctx.closed) throw fail("E_SERVICE_DOWN", { message: "内核已经销毁，不能再取 api" });
  const old = ctx.ports.get(key);
  if (old) return old;
  const d = ctx.defs.get(id);
  if (!d) throw fail("E_SERVICE_OP", { message: "没有这个服务：" + id });
  const f = {};
  const bound = new Map();
  for (const op of ops || d.manifest.provides) {
    Object.defineProperty(f, op, {
      enumerable: true,
      configurable: true,
      get() {
        const box = ctx.built.get(id);
        const v = box && box.api ? box.api[op] : undefined;
        if (typeof v !== "function" && v !== undefined) return v;
        // 调用时才查当前实现：服务可以先拿端口、后建目标；目标重插后旧端口也不能绕过能力门。
        let fn = bound.get(op);
        if (!fn) { fn = (...args) => ctx.invoke(id, op, args, undefined, caller); bound.set(op, fn); }
        return fn;
      },
    });
  }
  Object.freeze(f);
  ctx.ports.set(key, f);
  return f;
}

export function ctxOf(ctx, id) {
  const d = ctx.defs.get(id);
  const granted = {};
  for (const s of d.manifest.services || []) granted[s] = ctx.platform[s];
  return {
    services: Object.freeze(granted),
    clock: ctx.clock,
    log: ctx.log,
    port: (target) => portOf(ctx, id, target),
    call: (target, op, ...args) => ctx.invoke(target, op, args, undefined, id),
  };
}
