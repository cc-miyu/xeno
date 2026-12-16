import { fail } from "../../core/errors.js";

export function encodeArg(value, signals, prefix) {
  if (value == null) return value;
  if (typeof value === "object" && typeof value.addEventListener === "function" && "aborted" in value) {
    // 同一条消息里同一个 AbortSignal 只发一个短 id；id 带调用前缀，不会和
    // 上一条消息的 s1 在 Worker 全局表里串线。aborted 随消息带过去，避免
    // “abort 先到、主消息后到”时 Worker 还没建出对应信号。
    let id = signals.get(value);
    if (!id) {
      id = prefix + ":s" + (signals.size + 1);
      signals.set(value, id);
    }
    return { __miyuSignal: id, aborted: !!value.aborted };
  }
  if (Array.isArray(value)) return value.map((x) => encodeArg(x, signals, prefix));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = encodeArg(v, signals, prefix);
    return out;
  }
  return value;
}

export function decodeError(raw) {
  if (!raw) return fail("E_WORKER_DOWN", { message: "隔离 Worker 返回了空错误" });
  if (raw.name === "MiyuError" && raw.code) return fail(raw.code, raw);
  const e = fail("E_WORKER_DOWN", { message: String(raw.message || "隔离 Worker 出错") });
  e.cause = raw;
  return e;
}
