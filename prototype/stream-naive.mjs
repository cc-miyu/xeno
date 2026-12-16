// 原型 A：收到一块就直接写 textContent。
// 语义上能落全文，但每次写都会重建整段文本；20k 字按 1 字一块会变成 O(n²)。
export function createNaive(host) {
  let target = "";
  let writes = 0;
  let maxWrite = 0;
  return {
    push(text) {
      const s = String(text || "");
      if (!s) return;
      target += s;
      writes += 1;
      maxWrite = Math.max(maxWrite, s.length);
      host.textContent += s;
    },
    end() {},
    text() { return target; },
    stats() { return { writes, maxWrite, shown: host.textContent.length }; },
  };
}
