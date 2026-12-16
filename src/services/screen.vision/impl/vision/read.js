import { safeCall } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";

const PAGE_MAX = 6000;

export async function readPage({ tabs, clock }, tabId) {
  // 读正文发生在识屏主 turn 之前，也必须有自己的上限；否则页面脚本卡死时
  // 整个识屏会被一次 tabs.ask 拖住，连取消都没有入口。
  const limit = clock && typeof clock.turn === "function" ? clock.turn({ turnMs: 8000 }) : null;
  const base = { tabId, signal: limit && limit.signal };
  try {
    const got = await tabs.ask("read", { max_chars: PAGE_MAX }, base);
    return {
      text: String((got && got.text) || "").slice(0, PAGE_MAX),
      title: String((got && got.meta && got.meta.title) || ""),
      url: String((got && got.meta && got.meta.url) || ""),
    };
  } catch (e) {
    return { text: "", title: "", url: "", error: coerce(e) };
  } finally {
    if (limit) safeCall(() => limit.close());
  }
}
