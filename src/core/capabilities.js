import { fail } from "./errors.js";

const ID_RE = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/;
const PLATFORM = new Set(["browser", "storage", "seed", "confirm"]);
const ISOLATION = new Set(["realm", "worker"]);

export function checkManifest(m) {
  if (!m || typeof m !== "object") throw fail("E_SERVICE_BAD", { message: "service.json 不是对象" });
  for (const k of ["id", "provides", "requires", "grants"]) {
    if (!(k in m)) throw fail("E_SERVICE_BAD", { message: "service.json 缺字段：" + k });
  }
  if (!ID_RE.test(String(m.id || ""))) throw fail("E_SERVICE_BAD", { message: "服务 id 不合法：" + m.id });
  if (!Array.isArray(m.provides) || !m.provides.length) throw fail("E_SERVICE_BAD", { message: m.id + " 没有 provides" });
  if (new Set(m.provides).size !== m.provides.length) throw fail("E_SERVICE_BAD", { message: m.id + " 的 provides 有重复 op" });
  if (!Array.isArray(m.requires)) throw fail("E_SERVICE_BAD", { message: m.id + " 的 requires 不是数组" });
  if (m.requires.includes(m.id)) throw fail("E_SERVICE_BAD", { message: m.id + " 把自己写进了 requires" });
  if (!m.grants || typeof m.grants !== "object" || Array.isArray(m.grants)) {
    throw fail("E_GRANT_BAD", { message: m.id + " 的 grants 必须是对象" });
  }
  const services = m.services === undefined ? [] : m.services;
  if (!Array.isArray(services)) throw fail("E_SERVICE_BAD", { message: m.id + " 的 services 不是数组" });
  for (const s of services) if (!PLATFORM.has(s)) throw fail("E_SERVICE_BAD", { message: m.id + " 申请了未知平台服务：" + s });
  const isolation = m.isolation === undefined ? "realm" : m.isolation;
  if (!ISOLATION.has(isolation)) throw fail("E_SERVICE_BAD", { message: m.id + " 的 isolation 不合法：" + isolation });
  if (isolation === "worker") {
    if (typeof m.worker !== "string" || !m.worker.trim()) {
      throw fail("E_SERVICE_BAD", { message: m.id + " 是 Worker 隔离服务，但 worker 入口为空" });
    }
    if (m.requires.length) {
      throw fail("E_SERVICE_BAD", { message: m.id + " 是 Worker 隔离服务，不能依赖同 realm 的服务" });
    }
  }
  // 默认 realm 要在返回值里坐实：下游拿到的清单必须自带这个字段，
  // 否则「没写」和「写了 worker」在比较时长得一样。
  return isolation === m.isolation ? m : Object.assign({}, m, { isolation });
}

// 二遍图检查：只有全部清单到齐，才能证明 grants 没写幽灵服务/幽灵 op。
export function checkGraph(defs) {
  for (const [id, d] of defs) {
    const m = d.manifest;
    for (const dep of m.requires) {
      if (!defs.has(dep)) throw fail("E_SERVICE_BAD", { message: id + " 依赖不存在的服务：" + dep });
    }
    for (const [target, ops] of Object.entries(m.grants)) {
      if (!m.requires.includes(target)) {
        throw fail("E_GRANT_BAD", { message: id + " 给 " + target + " 授权，但 requires 没写它" });
      }
      const t = defs.get(target);
      if (!t) throw fail("E_GRANT_BAD", { message: id + " 给不存在的服务授权：" + target });
      if (!Array.isArray(ops) || !ops.length) throw fail("E_GRANT_BAD", { message: id + " 对 " + target + " 的 grants 必须是非空数组" });
      if (new Set(ops).size !== ops.length) throw fail("E_GRANT_BAD", { message: id + " 对 " + target + " 的 grants 有重复 op" });
      for (const op of ops) {
        if (!t.ops.has(op)) throw fail("E_GRANT_BAD", { message: id + " 授予了幽灵 op：" + target + "." + op });
      }
    }
    for (const dep of m.requires) {
      if (!m.grants[dep]) throw fail("E_GRANT_BAD", { message: id + " 依赖 " + dep + " 却没有 grants" });
    }
  }
}

export function allowed(def, target, op) {
  const ops = def.manifest.grants[target];
  return !!ops && ops.includes(op);
}
