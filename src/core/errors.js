// 内核只认「码 + 能不能重试」。
// 面向用户的标题、下一步提示、HTTP 状态改判都在 lib/errors——那些是协议层的业务，
// 内核拿它们没用，只会让最该保持稳定的 300 行跟着文案一起改。
const RETRY = new Set([
  "E_RATE", "E_NET", "E_TIMEOUT", "E_STREAM_CUT", "E_TOOL_FAIL", "E_INTERNAL",
  "E_SERVICE_DOWN", "E_WORKER_DOWN", "E_CONFIG_SAVE", "E_OCR_FAIL",
]);

export class MiyuError extends Error {
  constructor(code, message, extra) {
    super(message || code);
    this.name = "MiyuError";
    this.code = code;
    this.retryable = RETRY.has(code);
    this.status = 0;
    this.stage = "";
    this.traceId = "";
    Object.assign(this, extra || {});
  }
}

export const isMiyu = (e) => !!e && e.name === "MiyuError";

export function fail(code, extra, cause) {
  const e = new MiyuError(code, extra && extra.message, extra);
  if (cause) e.cause = cause;
  return e;
}

// 任何异常收成 MiyuError 的壳：不猜业务，只保 message。
// 需要“401 算钥匙错、断流算可重试”这类判断的，去 lib/errors 的 coerce。
export function wrap(e, fallback) {
  if (isMiyu(e)) return e;
  const o = e && typeof e === "object" ? e : { message: String(e == null ? "" : e) };
  return fail(fallback || "E_INTERNAL", {
    message: String(o.message || "没有给出原因"),
    status: Number(o.status) || 0,
    stage: o.stage || "",
    traceId: o.traceId || "",
  }, e);
}
