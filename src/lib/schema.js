import { fail } from "../core/errors.js";

export const S = {
  str: (desc, o) => Object.assign({ type: "string" }, o || {}, { desc }),
  num: (desc, o) => Object.assign({ type: "number" }, o || {}, { desc }),
  bool: (desc, o) => Object.assign({ type: "boolean" }, o || {}, { desc }),
  one: (desc, list, o) => Object.assign({ type: "enum", enum: list }, o || {}, { desc }),
  arr: (desc, of, o) => Object.assign({ type: "array", of }, o || {}, { desc }),
  obj: (desc, fields, o) => Object.assign({ type: "object", fields }, o || {}, { desc }),
};

const isNil = (v) => v === null || v === undefined;
const MAX_STR = 200000;
const EMPTY_IN = Object.freeze({});
const PLANS = new WeakMap();
const SCHEMAS = new WeakMap();

function planOf(spec) {
  if (!spec || typeof spec !== "object") return { keys: [], spec: EMPTY_IN };
  let p = PLANS.get(spec);
  if (!p) {
    p = { keys: Object.keys(spec), spec };
    PLANS.set(spec, p);
  }
  return p;
}

function pick(one, raw) {
  const spec = one || {};
  let v = raw;
  switch (spec.type) {
    case "string": {
      if (typeof v === "number" || typeof v === "boolean") v = String(v);
      if (typeof v !== "string") return { bad: "要一段文字" };
      v = spec.trim === false ? v : v.trim();
      if (spec.maxLen && v.length > spec.maxLen) {
        return { bad: "太长：" + v.length + " 字，上限 " + spec.maxLen + "。要么切短，要么分成几次" };
      }
      if (v.length > MAX_STR) return { bad: "文字太长（" + v.length + " 字符）" };
      if (spec.minLen && v.length < spec.minLen) return { bad: "至少要 " + spec.minLen + " 个字" };
      if (spec.pattern && !spec.pattern.test(v)) return { bad: "格式不对" };
      return { v };
    }
    case "number": {
      if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) v = Number(v);
      if (typeof v !== "number" || !Number.isFinite(v)) return { bad: "要一个数字" };
      if (spec.int && !Number.isInteger(v)) return { bad: "要整数" };
      if (spec.min !== undefined && v < spec.min) return { bad: "最小 " + spec.min };
      if (spec.max !== undefined && v > spec.max) return { bad: "最大 " + spec.max };
      return { v };
    }
    case "boolean": {
      if (typeof v === "string") {
        if (/^(true|1|yes|on)$/i.test(v)) v = true;
        else if (/^(false|0|no|off)$/i.test(v)) v = false;
      }
      if (typeof v !== "boolean") return { bad: "要 true/false" };
      return { v };
    }
    case "enum": {
      const list = spec.enum || [];
      const s = String(v);
      if (!list.includes(s)) return { bad: "只能是 " + list.join(" / ") };
      return { v: s };
    }
    case "array": {
      if (!Array.isArray(v)) return { bad: "要一个数组" };
      if (spec.maxItems && v.length > spec.maxItems) {
        return { bad: "一次最多 " + spec.maxItems + " 项，这次给了 " + v.length + " 项，请分批" };
      }
      const out = [];
      for (let i = 0; i < v.length; i += 1) {
        const got = pick(spec.of, v[i]);
        if (got.bad) return { bad: "第 " + i + " 项" + got.bad };
        out.push(got.v);
      }
      return { v: out };
    }
    case "object": {
      if (!v || typeof v !== "object" || Array.isArray(v)) return { bad: "要一个对象" };
      return { v: validate(spec.fields || {}, v) };
    }
    default:
      return { v };
  }
}

export function validate(spec, input) {
  const plan = planOf(spec);
  const fields = plan.spec;
  const raw = input && typeof input === "object" ? input : EMPTY_IN;
  const out = {};
  let missing = null;
  for (const key of plan.keys) {
    const one = fields[key];
    let v = raw[key];
    if (isNil(v) || (v === "" && one.type !== "string")) v = one.def;
    if (isNil(v)) {
      // required + unless：两个定位参数二选一。by_text 给了就不算缺 idx，
      // 缺的两个都没给时仍然按 idx 报字段名。
      if (one.required && !(one.unless && !isNil(raw[one.unless]) && raw[one.unless] !== "")) {
        (missing || (missing = [])).push(key);
      }
      continue;
    }
    const got = pick(one, v);
    if (got.bad) {
      throw fail("E_TOOL_ARGS", {
        message: "参数 " + key + "：" + got.bad,
        field: key,
        expect: one.type,
        got: String(v).slice(0, 40),
      });
    }
    out[key] = got.v;
  }
  if (missing) {
    throw fail("E_TOOL_ARGS", {
      message: "缺参数 " + missing.join("、"),
      missing,
      field: missing.length === 1 ? missing[0] : undefined,
    });
  }
  return out;
}

export function toJSONSchema(spec) {
  if (spec && typeof spec === "object") {
    const hit = SCHEMAS.get(spec);
    if (hit) return hit;
  }
  const plan = planOf(spec);
  const props = {};
  const required = [];
  for (const key of plan.keys) {
    const one = plan.spec[key];
    const j = { description: one.desc || "" };
    if (one.type === "enum") { j.type = "string"; j.enum = one.enum; }
    else if (one.type === "array") { j.type = "array"; j.items = toJSONSchema({ x: one.of || {} }).properties.x || {}; }
    else if (one.type === "object") { const sub = toJSONSchema(one.fields || {}); j.type = "object"; j.properties = sub.properties; if (sub.required.length) j.required = sub.required; }
    else j.type = one.type || "string";
    if (one.min !== undefined) j.minimum = one.min;
    if (one.max !== undefined) j.maximum = one.max;
    if (one.int) j.type = "integer";
    if (one.minLen) j.minLength = one.minLen;
    if (one.maxLen) j.maxLength = one.maxLen;
    if (one.pattern) j.pattern = one.pattern.source;
    if (one.type === "enum" && one.def !== undefined) j.default = one.def;
    props[key] = j;
    if (one.required) required.push(key);
  }
  const schema = { type: "object", properties: props, required };
  if (spec && typeof spec === "object") SCHEMAS.set(spec, schema);
  return schema;
}
