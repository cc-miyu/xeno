import { fail, later, cancelLater } from "../../../core/index.js";

// 剪贴板命令单独成族：读写都只在页面权限内做，不碰后台。
// 浏览器可以一直不给响应：readText 在没有用户手势时不是报错，是永远 pending。
// 没有上限的 await 会把整条动作链挂住，只给超时，不给“再等等”。
const CLIP_MS = 1200;
function inTime(p, message) {
  let timer = 0;
  const guard = new Promise((_, reject) => {
    timer = later(CLIP_MS, () => reject(fail("E_TOOL_FAIL", { message, retryable: false })));
  });
  return Promise.race([p, guard]).finally(() => cancelLater(timer));
}

export function createClip({ w, d }) {
  return async function clip(args) {
    const a = args || {};
    if (a.action === "write") {
      const text = String(a.text == null ? "" : a.text);
      if (w.navigator && w.navigator.clipboard && w.navigator.clipboard.writeText) {
        await inTime(w.navigator.clipboard.writeText(text), "剪贴板写入没有响应：浏览器可能在等用户手势");
      } else {
        const ta = d.createElement("textarea");
        ta.value = text; d.body.appendChild(ta); ta.select();
        const ok = d.execCommand("copy");
        ta.remove();
        if (!ok) throw fail("E_TOOL_FAIL", { message: "剪贴板写入被浏览器拒绝" });
      }
      return "写入剪贴板 " + text.length + " 字";
    }
    let text = "";
    if (w.navigator && w.navigator.clipboard && w.navigator.clipboard.readText) {
      text = await inTime(w.navigator.clipboard.readText(), "剪贴板读取没有响应：浏览器要求先有一次真实点击，或没给 clipboardRead 权限");
    }
    else throw fail("E_TOOL_FAIL", { message: "这个环境不让读剪贴板；先在页面上点一下再试" });
    const raw = String(text || "").slice(0, 4000);
    // paste 要的是原文，不能再走“剪贴板：”前缀；否则剪贴板内容本身以
    // 这三个字开头时会被多剥一层。
    return a.raw ? raw : "剪贴板：" + raw;
  };
}
