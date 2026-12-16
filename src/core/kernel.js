import { fail } from "./errors.js";
import { createClock } from "./clock.js";
import { checkManifest, checkGraph } from "./capabilities.js";
import { EMPTY_STATS, p95Of } from "./kernel/metrics.js";
import { invoke } from "./kernel/invoke.js";
import { ctxOf, facadeOf } from "./kernel/ports.js";
import { ensure, boot as bootKernel, dispose as disposeKernel } from "./kernel/lifecycle.js";

// 逻辑微内核：注册、路由、能力、生命周期四件事。
// 它不 import 任何业务服务；业务服务也不 import 彼此，只拿 ctx.port 的窄端口。
// 服务没有“上线/下线”之分：要么建好了在跑，要么没建好，下一次调用就再建一次。
export function createKernel(opt) {
  const o = opt || {};
  const name = String(o.name || "kernel");
  const ctx = {
    name,
    clock: o.clock || createClock(),
    platform: o.platform || {},
    log: o.log || { warn() {}, error() {}, debug() {} },
    defs: new Map(), built: new Map(), creating: new Set(), stats: new Map(),
    inflight: new Map(), ports: new Map(), closed: false,
    // 策略：一次跨服务调用允许多大的参数。内核只负责"怎么量、超了怎么说"，
    // "允许多大"由装配点给——低配机器想更紧就传更小，写测试想放开就传 0。
    limits: { maxArgsBytes: Number(o.maxArgsBytes) >= 0 ? Number(o.maxArgsBytes) : 64 * 1024 },
  };
  // 隔离策略不是内核的事：谁要隔离、超时多少、地址怎么取，都由外面给一个
  // spawn(def, onDown) 回来。内核只负责「拿不到盒子就当这个服务不可用」。
  if (o.spawn !== undefined && typeof o.spawn !== "function") {
    throw fail("E_SERVICE_BAD", { message: "spawn 必须是函数：内核用它换隔离实现" });
  }
  ctx.spawn = o.spawn || null;

  for (const m of o.services || []) {
    const manifest = checkManifest(m && m.manifest);
    if (!m.create || typeof m.create !== "function") throw fail("E_SERVICE_BAD", { message: manifest.id + " 没有 create(ctx)" });
    if (ctx.defs.has(manifest.id)) throw fail("E_SERVICE_BAD", { message: "服务 id 重复：" + manifest.id });
    ctx.defs.set(manifest.id, { manifest, create: m.create, ops: new Set(manifest.provides) });
    ctx.inflight.set(manifest.id, 0);
    ctx.stats.set(manifest.id, EMPTY_STATS());
  }
  checkGraph(ctx.defs);

  ctx.invoke = (id, op, args, meta, caller) => invoke(ctx, id, op, args, meta, caller);
  ctx.ctxOf = (id) => ctxOf(ctx, id);

  function healthOf(id) {
    const s = ctx.stats.get(id);
    const box = ctx.built.get(id);
    let detail;
    if (!box) detail = { ok: true, reason: "not-built" };
    else {
      try { detail = typeof box.health === "function" ? box.health() : { ok: true }; }
      catch (e) { detail = { ok: false, reason: "health threw", message: String((e && e.message) || e) }; }
    }
    return {
      id, state: box ? "up" : "idle", calls: s.calls, fails: s.fails, streak: s.streak,
      p95ms: p95Of(s), api: !!box, isolation: ctx.defs.get(id).manifest.isolation, detail,
    };
  }

  const api = {
    name,
    boot: async () => { await bootKernel(ctx); return api; },
    call: (id, op, args, meta) => invoke(ctx, id, op, args, meta, "host"),
    api: (id) => facadeOf(ctx, id),
    ensure: (id) => ensure(ctx, id),
    has: (id) => ctx.defs.has(id),
    ids: () => Array.from(ctx.defs.keys()),
    manifest: (id) => (ctx.defs.get(id) || {}).manifest || null,
    // 只是问清单，不顺手把服务建起来。
    keys: (id) => { const d = ctx.defs.get(id); if (!d) throw fail("E_SERVICE_OP", { message: "没有这个服务：" + id }); return Array.from(d.ops); },
    state: (id) => { if (!ctx.defs.has(id)) throw fail("E_SERVICE_OP", { message: "没有这个服务：" + id }); return ctx.built.has(id) ? "up" : "idle"; },
    stats: healthOf,
    health: () => ({ host: name, services: Array.from(ctx.defs.keys()).map(healthOf) }),
    dispose: () => disposeKernel(ctx),
  };
  if (typeof o.devHooks === "function") Object.assign(api, o.devHooks(ctx) || {});
  return api;
}
