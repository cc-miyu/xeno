import { fail, isMiyu } from "../../core/errors.js";
import { CODES, rowOf } from "./catalog.js";

const QUOTA_RE = /Free usage limit|free usage limit|free quota|quota exceeded|额度.*(用完|见底)|免费.*额度/i;

// 把任何东西收成一个带码的错误。
// 这里是「业务判断」：HTTP 状态怎么改判、文案像不像断流——所以它不在内核里。
export function coerce(e, fallback) {
  if (isMiyu(e)) {
    if (!rowOf(e.code)) return fail(fallback || "E_INTERNAL", { message: String(e.message || "") }, e);
    // 本机 OpenCode 会把免费池耗尽塞进 session.execution.failed，
    // 外层只看到 E_TOOL_FAIL。这里按原文改判额度，不然调度器会把它
    // 当成线路故障，最后只剩一句“没有一条线接上”。
    // 已经是 E_QUOTA 的不能再按自己的提示文本二次包装，否则 retryAfterMs
    // 和 traceId 会在第一次改判后被清空，调用方拿不到真实的等待时间。
    if (e.code !== "E_QUOTA" && QUOTA_RE.test(String(e.message || ""))) {
      return fail("E_QUOTA", {
        status: Number(e.status) || 0,
        retryAfterMs: Number(e.retryAfterMs) || 0,
        stage: e.stage || "",
        traceId: e.traceId || "",
        message: "当前模型的免费额度用完了；换模型、接自己的 provider，或等额度刷新",
      }, e);
    }
    return e;
  }
  const o = e && typeof e === "object" ? e : { message: String(e == null ? "" : e) };
  const msg = String(o.message || "");
  const st = Number(o.status) || 0;

  if (o.code === "FreeUsageLimit" || o.quota || QUOTA_RE.test(msg)) {
    return fail("E_QUOTA", {
      status: st,
      retryAfterMs: Number(o.retryAfterMs) || 0,
      stage: o.stage || "",
      traceId: o.traceId || "",
      message: "当前模型的免费额度用完了；换模型、接自己的 provider，或等额度刷新",
    }, e);
  }
  if (o.code && rowOf(o.code)) {
    const extra = { status: st, message: msg || rowOf(o.code).title, stage: o.stage || "", traceId: o.traceId || "" };
    const wait = Number(o.retryAfterMs);
    if (Number.isFinite(wait) && wait > 0) extra.retryAfterMs = wait;
    return fail(o.code, extra, e);
  }
  if (o.aborted || o.name === "AbortError") {
    return fail(o.timeout ? "E_TIMEOUT" : "E_CANCEL", { message: o.timeout ? "等太久没回完整段话" : "已停下" }, e);
  }
  if (o.timeout) return fail("E_TIMEOUT", { message: msg || "等太久没回话" }, e);
  if (o.badKey || st === 401) return fail("E_KEY_BAD", { status: st, message: msg }, e);
  if (st === 429 && /quota|free/i.test(msg)) {
    return fail("E_QUOTA", { status: st, retryAfterMs: Number(o.retryAfterMs) || 0, message: msg }, e);
  }
  if (st === 429) return fail("E_RATE", { status: st, retryAfterMs: Number(o.retryAfterMs) || 0, message: msg }, e);
  if (st === 402) return fail("E_QUOTA", { status: st, retryAfterMs: Number(o.retryAfterMs) || 0, message: msg }, e);
  if (st === 404 || st === 405) return fail("E_NET", { status: st, retryable: false, message: msg || "这条路径在这台服务上不存在" }, e);
  if (st >= 500) return fail("E_NET", { status: st, message: msg || "上游 " + st }, e);
  // 有明确的 4xx 就信状态码，不再按文案猜。
  // 以前文本猜测写在这行前面，而 /断|cut|closed/ 与 /gone/ 都宽得离谱：
  //   400「无法判断该请求的格式」→ 命中“断”→ E_STREAM_CUT（可重试，冷却 60 秒）
  //   422「诊断信息不完整」      → 同理
  //   400「the field is gone」  → E_PAGE_GONE
  // 结果是请求本身错了却被当成线路坏了，白重试、还连坐模型。
  // 408/409/425 是“这一趟运气不好”，不是请求写错了。
  if (st === 408) return fail("E_TIMEOUT", { status: st, message: msg || "上游等超时" }, e);
  if (st === 409 || st === 425) return fail("E_NET", { status: st, message: msg || "上游 " + st }, e);
  // 其余 4xx 是请求本身不合格：同一个请求再发一次也一样错，必须标成不可重试，
  // 否则调度器会白重试一轮，用户多等一次。
  if (st >= 400) return fail("E_TOOL_FAIL", { status: st, retryable: false, message: msg }, e);
  // 没有状态码的裸错误才按文案分类。这里的词必须能定位到「哪一种失败」，
  // 不能是“判断/诊断”里也会出现的单字。
  if (/卡死|\bhung\b/i.test(msg)) return fail("E_PAGE_HUNG", { message: msg }, e);
  if (/没找到|元素没了|\bnot found\b|\bpage.?gone\b|\bno such element\b|\btarget closed\b/i.test(msg)) return fail("E_PAGE_GONE", { message: msg }, e);
  if (/NetworkError|fetch failed|连不上|Failed to fetch|没铺这条线/i.test(msg)) {
    return fail("E_NET", { status: st, message: msg || "连不上" }, e);
  }
  if (/断流|断开|断了|连接断|意外中断|\bstream (cut|closed)\b|\bconnection (closed|reset|aborted)\b|\bsocket hang up\b|\bcut off\b/i.test(msg) || o.network) {
    return fail("E_STREAM_CUT", { message: msg || "连接断了" }, e);
  }
  return fail(fallback || "E_INTERNAL", { message: msg || "没有给出原因" }, e);
}

export { CODES };
