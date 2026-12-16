// 侧栏历史只保留“下一次请求真正会用到”的部分。
// 后台 historyPlan 的硬预算是 24000 字；这里按同一预算前置裁剪，
// 避免把 8 轮 × 20k 的全文反复序列化、跨进程搬运再让后台丢掉。
export const HISTORY_CHARS = 24000;
const MAX_ROWS = 512;

const textLen = (row) => String((row && row.content) || "").replace(/\s+/g, " ").trim().length;

export function createHistory({ limit = HISTORY_CHARS, maxRows = MAX_ROWS } = {}) {
  let rows = [];
  let chars = 0;

  const trim = () => {
    while ((chars > limit || rows.length > maxRows) && rows.length > 2) {
      const old = rows.shift();
      chars -= textLen(old);
    }
  };

  return {
    remember(user, assistant) {
      if (user) {
        rows.push({ role: "user", content: String(user) });
        chars += textLen(rows[rows.length - 1]);
      }
      if (assistant) {
        rows.push({ role: "assistant", content: String(assistant) });
        chars += textLen(rows[rows.length - 1]);
      }
      trim();
    },
    // 返回只读快照：调用方把它交给 request 后不会再改内部数组。
    snapshot() {
      return rows.slice();
    },
    clear() {
      rows = [];
      chars = 0;
    },
    get size() { return rows.length; },
    get chars() { return chars; },
  };
}
