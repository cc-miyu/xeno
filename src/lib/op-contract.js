import { fail } from "../core/errors.js";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const label = (service, op, field) => service + "." + op + (field ? " 的参数 " + field : "");

function typeOk(type, v) {
  if (type === "string") return typeof v === "string";
  if (type === "number") return typeof v === "number" && Number.isFinite(v);
  if (type === "boolean") return typeof v === "boolean";
  if (type === "array") return Array.isArray(v);
  if (type === "object") return isObj(v);
  return true;
}

function checkFields(service, op, fields, value, prefix) {
  if (!fields) return;
  for (const [key, spec] of Object.entries(fields)) {
    const v = value[key];
    if (v === undefined || v === null) {
      if (spec && spec.required) {
        throw fail("E_TOOL_ARGS", {
          message: label(service, op, prefix + key) + " 缺失",
          service, op, field: prefix + key,
        });
      }
      continue;
    }
    if (spec && spec.type && !typeOk(spec.type, v)) {
      throw fail("E_TOOL_ARGS", {
        message: label(service, op, prefix + key) + " 要是 " + spec.type,
        service, op, field: prefix + key, expect: spec.type,
      });
    }
    if (spec && spec.type === "object" && spec.fields) checkFields(service, op, spec.fields, v, prefix + key + ".");
  }
}

// 只校验 contracts.json 里点名的热 op。没写 schema 的 op 保持旧行为，
// 不把 34 个 op 一次性套上类型系统；成功路径不复制参数对象。
export function checkArgs(service, contract, op, argv) {
  const spec = contract && contract.ops && contract.ops[op] && contract.ops[op].args;
  if (!spec || spec === "array" || !Array.isArray(spec.items)) return argv;
  for (let i = 0; i < spec.items.length; i += 1) {
    const one = spec.items[i] || {};
    const v = argv[i];
    if (v === undefined || v === null) {
      if (one.required) {
        throw fail("E_TOOL_ARGS", {
          message: label(service, op, one.name) + " 缺失",
          service, op, field: one.name,
        });
      }
      continue;
    }
    if (one.type && !typeOk(one.type, v)) {
      throw fail("E_TOOL_ARGS", {
        message: label(service, op, one.name) + " 要是 " + one.type,
        service, op, field: one.name, expect: one.type,
      });
    }
    if (one.type === "object" && one.fields) checkFields(service, op, one.fields, v, one.name + ".");
  }
  return argv;
}
