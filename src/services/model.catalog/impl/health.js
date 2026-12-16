import { CODES } from "../../../lib/errors/catalog.js";
import { dict } from "../../../core/table.js";

// 模型冷却只答一个问题：这次失败，还要不要在这个模型上再试。
// 判据只有一个 —— 这条错误**能不能重试**：
//   能重试（retryable）说明是线路/模型/服务侧的毛病，冷却 5 分钟，让路由换条线；
//   不能重试说明是决策类的错（参数、权限、模式、预算），换线也一样错，冷却它纯属连坐。
//
// 从前这里是一串 if + `return COOL_MS` 兜底：凡是忘了列进 if 的码，默认把模型关 5 分钟。
// 而忘了列的恰恰都是「跟模型无关」的那些：
//   E_BUSY   用户手快点了两次发送  → 模型被踢下线 5 分钟
//   E_STEPS  这一轮步数用完        → 同理
//   E_NO_OCR 没装 tesseract        → 同理
//   E_CAP_DENIED 调了没授权的 op   → 同理
// 一次误触就能把整池候选打到「没有一条线接上」，用户看到的却是另一句完全不同的话。

export const COOL_MS = 5 * 60 * 1000;

// 只有四种情况与「retryable ? 5 分钟 : 0」这条默认不同。
const OVERRIDE = dict({
  E_RATE: 0,            // 撞速率上限：等几秒就恢复；关 5 分钟等于把整池打残
  E_TIMEOUT: 60 * 1000, // 等太久：短冷却，不代表模型坏了
  E_STREAM_CUT: 60 * 1000, // 断流：这次传输被上游掐了，同上
  E_TOOL_FAIL: 0,       // 动作没成：页面与元素的事，与模型无关
});

export function heatOf(err) {
  const code = String((err && err.code) || "");
  if (!code) return 0;
  // OVERRIDE 也是 null 原型字典：`code in OVERRIDE` 那种写法会命中原型链
  // （heatOf({code:"constructor"}) 返回 Object 构造函数），这里不会。
  if (OVERRIDE[code] !== undefined) return OVERRIDE[code];
  // 判据是「这一次」该不该冷却，不是「这一类」。
  // coerce 会把个别失败的 retryable 覆盖掉（404「这条路径不存在」= 不可重试），
  // 只看码表就会把一次“请求写错了”记成 5 分钟线路故障。
  if (typeof err.retryable === "boolean") return err.retryable ? COOL_MS : 0;
  const row = CODES[code];
  return row && row.retryable ? COOL_MS : 0;
}

// 给门禁用：把每个已知码的分类结论摊开，而不是让人读 if 串自己推。
// 返回 { code, retryable, heat, why }，why 只说明它是默认走出来的还是被覆盖的。
export function heatTable() {
  return Object.keys(CODES).map((code) => ({
    code,
    retryable: CODES[code].retryable,
    heat: heatOf({ code }),
    why: OVERRIDE[code] !== undefined ? "override" : "default",
  }));
}
