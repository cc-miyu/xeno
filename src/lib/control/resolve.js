// 参数层：名字→工具（整名精确匹配），参数→按 shape 具名落位。
// 这里不发明名字、不丢名字、不猜。缺必填与类型不符都返回可枚举的错误码。

const num = (v, d) => {
  if (typeof v === "boolean") return { err: "TYPE" };
  if (typeof v === "string" && v.trim() === "") return { err: "TYPE" };
  const n = Number(v);
  if (!Number.isFinite(n)) return { err: "TYPE" };
  if (d.int && !Number.isInteger(n)) return { err: "NOT_INT" };
  if (d.min !== undefined && n < d.min) return { err: "TOO_SMALL", min: d.min };
  if (d.max !== undefined && n > d.max) return { err: "TOO_BIG", max: d.max };
  return { v: n };
};

const bool = (v) => {
  if (typeof v === "boolean") return { v };
  if (v === 1 || v === 0) return { v: v === 1 };
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (s === "true" || s === "1") return { v: true };
    if (s === "false" || s === "0") return { v: false };
  }
  return { err: "TYPE" };
};

const str = (v, d) => {
  if (typeof v === "object") return { err: "TYPE" };
  let s = String(v);
  if (d.maxLen && s.length > d.maxLen) s = s.slice(0, d.maxLen);
  return { v: s };
};

const enumv = (v, d) => {
  const s = String(v);
  if (!d.enum.includes(s)) return { err: "NOT_IN_ENUM", allowed: d.enum };
  return { v: s };
};

function coerce(v, d) {
  if (d.type === "number") return num(v, d);
  if (d.type === "boolean") return bool(v);
  if (d.type === "enum") return enumv(v, d);
  return str(v, d);
}

// 名字→工具：1 正式名 2 整名别名 3 act 动作（生成期枚举，不是猜）
function pickOp(lex, name) {
  if (Object.hasOwn(lex.ops, name)) return { op: name };
  if (Object.hasOwn(lex.alias, name)) return { op: lex.alias[name] };
  if (lex.actActions.includes(name)) return { op: "browser_act", action: name };
  return null;
}

// 未知名字给出“最近的正式名”，这是可查的提示，不是替代执行
function near(lex, name) {
  const n = String(name || "").toLowerCase();
  const all = [...Object.keys(lex.ops).map((k) => k.replace(/^browser_/, "")), ...lex.actActions];
  const hit = all.filter((k) => k.includes(n) || n.includes(k));
  return hit.slice(0, 4);
}

export function resolve(lex, name, rawArgs) {
  const hit = pickOp(lex, String(name || ""));
  if (!hit) return { ask: true, reason: "UNKNOWN_NAME", input: String(name || ""), near: near(lex, name) };
  const op = hit.op;
  const def = lex.ops[op];
  const shape = def.args;
  const argAlias = def.argAlias || {};
  const args = {};
  const ignored = [];
  const errs = [];

  // 整名 action 走参数，与显式 action 参数合并；两处冲突以显式参数为准并记录
  if (hit.action) args.action = hit.action;
  if (hit.action && rawArgs && rawArgs.action !== undefined && String(rawArgs.action) !== hit.action) {
    return { error: "ACTION_CONFLICT", text: "名字与 action= 冲突：" + hit.action + " / " + rawArgs.action };
  }

  for (const [k, v] of Object.entries(rawArgs || {})) {
    if (hit.action && k === "action") continue;
    const real = Object.hasOwn(shape, k) ? k : argAlias[k];
    if (!real) { ignored.push(k); continue; }
    if (args[real] !== undefined && String(args[real]) !== String(v)) return { error: "DUP_ARG", text: real + " 两个值" };
    const c = coerce(v, shape[real]);
    if (c.err) { errs.push({ arg: real, code: c.err, allowed: c.allowed, min: c.min, max: c.max }); continue; }
    args[real] = c.v;
  }

  // 承载者路由（通用规则，只判条件不判名字）：
  // 某个工具与 act 同名、而它的必填定位参数缺失、输入里却带着通用定位依据时，
  // 这次调用只能由 act 承载。不是特例，对所有同名动作一致生效。
  const CARRIER = ["by_text", "selector", "role", "x", "y"];
  const shortName = op.replace(/^browser_/, "");
  if (op !== "browser_act" && shortName !== op && lex.actActions.includes(shortName)) {
    const lacksLocator = Object.entries(shape).some(([k, d]) => d.required && args[k] === undefined);
    const hasLocator = CARRIER.some((k) => args[k] !== undefined || rawArgs[k] !== undefined);
    // 载荷必须能完整迁移：act 的字段表装不下的参数绝不允许被静默丢掉
    const actShape = lex.ops.browser_act.args;
    const actAlias = lex.ops.browser_act.argAlias || {};
    const lost = Object.keys(rawArgs || {}).filter((k) => {
      if (k === "action") return false;
      if (Object.hasOwn(actShape, k) || actAlias[k]) return false;
      return !CARRIER.includes(k);
    });
    if (lacksLocator && hasLocator && !lost.length) return resolve(lex, "browser_act", { ...rawArgs, action: shortName });
    if (lacksLocator && hasLocator && lost.length) {
      return { error: "CARRIER_LOSSY", op, text: op + " 缺定位，而 " + lost.join("/") + " 装不进 act" };
    }
  }

  const missing = [];
  for (const [k, d] of Object.entries(shape)) if (d.required && args[k] === undefined) missing.push(k);

  if (missing.length) return { error: "MISSING_ARG", op, missing, ignored, text: op + " 缺 " + missing.join(",") };
  if (errs.length) return { error: "BAD_ARG", op, errs, text: op + " 参数不对：" + errs.map((e) => e.arg + "=" + e.code).join(",") };

  const out = { name: op, args };
  if (ignored.length) out.ignored = ignored;
  return out;
}
