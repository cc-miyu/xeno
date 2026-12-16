import { dict } from "../../core/table.js";

// 面向用户的错误目录：标题、下一步、可重试。
// 它属于协议层，不属于内核——内核只需要 code，不需要知道「页面脚本卡死了」这种话。
export const CODES = dict({
  E_NO_KEY:     { retryable: false, title: "还没填这一家的钥匙", tip: "设置 → 找到这一家的卡 → 填上密钥再试" },
  E_KEY_BAD:    { retryable: false, title: "钥匙不对（401）",     tip: "核对 ~/.config/opencode/service.json 或重启一下本机服务" },
  E_QUOTA:      { retryable: false, title: "这个模型的额度见底",   tip: "换同族不带 -free 的型号，或等提示的时间到了再试" },
  E_RATE:       { retryable: true,  title: "撞到速率上限",         tip: "按提示等几秒；连发动作是主因，池里留一路最省事" },
  E_NET:        { retryable: true,  title: "网络没通",             tip: "先确认浏览器能开网页；本机线路就看服务是不是还活着" },
  E_TIMEOUT:    { retryable: true,  title: "等太久没回话",         tip: "把「等回话的上限」调大一档，或换一条线" },
  E_CANCEL:     { retryable: false, title: "已停下",               tip: "这是你点的停止，不是故障" },
  E_BUSY:       { retryable: false, title: "这一轮还在跑",         tip: "等这一轮结束，或先点停止再发" },
  E_STREAM_CUT: { retryable: true,  title: "服务端把连接关了",     tip: "重发一次；连续出现就看本机服务日志" },
  E_PAGE_HUNG:  { retryable: false, title: "页面脚本卡死了",       tip: "已经替你刷新了这一页，重新 read 再操作" },
  E_PAGE_GONE:  { retryable: false, title: "页面变了，元素没了",   tip: "重新 read 一次拿新编号，别用上一轮的编号" },
  E_TOOL_ARGS:  { retryable: false, title: "动作参数不对",         tip: "按回执里点名的字段补齐再发" },
  E_TOOL_FAIL:  { retryable: true,  title: "动作没成",             tip: "看回执原文；换一个入口或先 read 确认元素还在" },
  E_TOOL_ROUTE: { retryable: false, title: "这轮候选没有这件工具",   tip: "按回执里的可用集合换一件；先 read 再决定下一步" },
  E_TOOL_EFFECT:{ retryable: false, title: "当前模式不执行这类动作", tip: "把点击/填写/清空/删除说成明确动作，再走 act 并确认" },
  E_TOOL_BLOCKED:{ retryable: false, title: "被安全策略拦下",         tip: "不要换参数重试；由用户自己提出并说明用途" },
  E_INTERNAL:   { retryable: true,  title: "服务内部出错",         tip: "重试一次；还这样就带上 traceId 反馈" },
  E_SERVICE_OP:  { retryable: false, title: "服务没有这个入口",     tip: "检查服务清单的 provides 和调用名是否一致" },
  E_SERVICE_DOWN:{ retryable: true,  title: "服务当前不可用",       tip: "内核销毁了，或隔离 Worker 起不来；重启扩展再试" },
  E_SERVICE_CYCLE:{ retryable: false, title: "服务依赖成环",         tip: "requires 里出现了互相等待，拆掉反向依赖" },
  E_SERVICE_BUSY:{ retryable: false, title: "服务还被依赖，不能拔",  tip: "先拔掉依赖它的服务，再拔它" },
  E_SERVICE_BAD: { retryable: false, title: "服务清单不合格",       tip: "清单缺 id / provides / create / grants" },
  E_CAP_DENIED: { retryable: false, title: "没有这项能力",         tip: "检查 service.json 的 grants；没授权的 op 不能调用" },
  E_GRANT_BAD:  { retryable: false, title: "能力表不合格",         tip: "grants 只能授予 requires 内的服务，op 必须真实存在" },
  E_WORKER_DOWN:{ retryable: true,  title: "隔离 Worker 断了",     tip: "重启扩展；下一次调用会自动重建 Worker" },
  E_CONFIG_SAVE:{ retryable: true,  title: "配置没写进浏览器",     tip: "看 storage.local 是否被同步/配额限制；重试一次，还不行就重启扩展" },
  // 下面五个原本是代码里裸写的字符串，码表里没有：拼错会静默落到 E_INTERNAL，
  // 用户看到的是“服务内部出错”，实际却是预算用完或 OCR 没装。
  E_STEPS:      { retryable: false, title: "这轮的步数用完了",     tip: "任务拆小一点分两轮发；或把「最多几步」调大" },
  E_CALLS:      { retryable: false, title: "这轮的调用次数用完了", tip: "同上：拆轮次，或调大「最多调用几次」" },
  E_TIME:       { retryable: false, title: "这轮的时间预算用完了", tip: "不是网络超时：任务跑到上限了，拆小重发" },
  E_NO_OCR:     { retryable: false, title: "本机 OCR 没接上",       tip: "装 tesseract 后任意文本模型都能读图；或勾一个带 vision 的模型" },
  E_OCR_FAIL:   { retryable: true,  title: "OCR 没认出字",         tip: "图太大或页面太糊；重试一次，仍不行就换视觉模型" },
});

export const rowOf = (code) => CODES[code] || null;
