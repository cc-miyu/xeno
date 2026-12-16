import { fail, safeCall, later, cancelLater } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { isInternal } from "../../../lib/index.js";
import { isFileUrl } from "../../../lib/net.js";

// 一次页面动作的对话：投递、失败重试一次（必要时补注入）、和停止赛跑、和硬上限赛跑。
// 这里不管标签页怎么找，只保证“要么拿到结果，要么给出一个能看懂的错误”。

// 页面侧的超时只管“等元素”，管不了“内容脚本卡死”：主线程被占满时
// sendMessage 永远不回，wait 自己的定时器也在同一个线程里，一起停摆。
// 没有这层硬上限时，一个死循环页面会把整轮对话永久挂住，只有用户点停止能救。
const MSG_TIMEOUT_MS = 60000;

// 线上真正用的是默认值，而测试每条都显式传了 msgTimeoutMs —— 变异实验把 60000
// 改成 0，5 条全过、门禁全绿，等于这条安全上限没有任何东西守着。
// 把“算上限”抽成纯函数导出，测试就能直接断言默认分支，不必真等 60 秒。
export const limitOf = (opt) => {
  const n = Number(opt && opt.msgTimeoutMs);
  return n > 0 ? n : MSG_TIMEOUT_MS;
};


export function createPageTalk(core) {
  const { pageCall, pageAlive, injectPage, tabFor } = core;

  const mapPageError = (e, op) => {
    const msg = String((e && e.message) || "");
    if (/timed out|timeout|超时/i.test(msg)) return fail("E_TIMEOUT", { message: "页面回话超时（" + op + "）", cause: e });
    if (/permission|not allowed|denied|拒绝/i.test(msg)) {
      return fail("E_TOOL_FAIL", { message: "浏览器拦了这个动作（" + op + "）：" + msg.slice(0, 80), cause: e });
    }
    return coerce(e, "E_PAGE_GONE");
  };

  async function ask(op, args, opt) {
    const o = opt || {};
    const tab = await tabFor(o.tabId);
    const signal = o.signal;
    let abortReject = null;
    const aborted = signal && !signal.aborted ? new Promise((_, reject) => { abortReject = reject; }) : null;
    const stopPage = () => {
      safeCall(() => core.pageCall(tab.id, "stop", {}).catch(() => {}));
      if (abortReject) abortReject(fail("E_CANCEL", { message: "页面动作已停止" }));
    };
    if (signal) {
      if (signal.aborted) { stopPage(); throw fail("E_CANCEL", { message: "页面动作已停止" }); }
      signal.addEventListener("abort", stopPage, { once: true });
    }
    const limit = limitOf(o);
    let timer = 0;
    const hardStop = new Promise((_, reject) => {
      timer = later(limit, () => reject(fail("E_TIMEOUT", {
        message: "页面 " + Math.round(limit / 1000) + " 秒没回应（可能卡死或标签被冻结）；这次动作已放弃，刷新后再试",
      })));
    });
    try {
      // 只给页面发 stop 不够：askPage 可能仍在等一次永远不回的 sendMessage。
      // 用 abort promise 和它赛跑，停止时立刻让执行器拿到 E_CANCEL。
      const racers = [askPage(op, args, tab), hardStop];
      if (aborted) racers.push(aborted);
      return await Promise.race(racers);
    } finally {
      if (timer) { cancelLater(timer); timer = 0; }
      if (signal) signal.removeEventListener("abort", stopPage);
    }
  }

  async function askPage(op, args, tab) {
    if (isFileUrl(tab.url)) {
      throw fail("E_TOOL_BLOCKED", {
        message: "这是本地文件页（file:），不会把本机文件内容读进模型上下文；请换普通网页。",
      });
    }
    if (isInternal(tab.url)) {
      throw fail("E_PAGE_GONE", {
        message: "这是 Firefox 内部页（" + String(tab.url).slice(0, 80) + "），没有可读正文；换普通网页或先打开目标页。",
      });
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await pageCall(tab.id, op, args);
      } catch (e) {
        const msg = String((e && e.message) || "");
        const missing = /Receiving end does not exist|Could not establish connection/i.test(msg)
          || (e && e.code === "E_PAGE_GONE" && /没回话/.test(msg));
        if (attempt === 0 && missing) {
          // 先 ping 一次：页面里已有旧注入（只是版本不配套）就不要重复注入，
          // 否则会把旧页面盒再跑一遍，反而多占内存。
          if (!(await pageAlive(tab.id))) {
            await injectPage(tab.id, e);
            continue; // 注入完成后再发同一条动作；这一轮失败不再触发二次注入
          }
          throw fail("E_PAGE_GONE", {
            message: "这一页有 Xeno 的注入，但它没接「" + op + "」这个动作（扩展版本可能不配套，重装一次）",
            cause: e,
          });
        }
        throw mapPageError(e, op);
      }
    }
    throw fail("E_PAGE_GONE", { message: "页面动作没有完成（" + op + "）" });
  }

  return { ask, askPage, mapPageError };
}
