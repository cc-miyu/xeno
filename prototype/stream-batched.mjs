// 原型 B：target 先累积，按 32 字一帧 appendData；不重建整段文本。
// 这是同步 flush 原型，用来和 A 在同一 workload/oracle 下比较；
// 生产实现仍由 ui.stream 的 rAF/block 版本承接。
const MAX = 32;
export function createBatched(host) {
  host.textContent = "";
  const node = host.ownerDocument.createTextNode("");
  host.appendChild(node);
  let target = "";
  let shown = 0;
  let frames = 0;
  let maxFrame = 0;

  const paint = () => {
    while (shown < target.length) {
      const left = target.length - shown;
      const step = Math.min(left, MAX);
      let end = shown + step;
      const last = target.charCodeAt(end - 1);
      if (last >= 0xd800 && last <= 0xdbff) {
        if (end < target.length) {
          if (step >= MAX) end -= 1;
          else end += 1;
        } else break;
      }
      if (end <= shown) break;
      const piece = target.slice(shown, end);
      node.appendData(piece);
      shown = end;
      frames += 1;
      maxFrame = Math.max(maxFrame, piece.length);
    }
  };

  return {
    push(text) {
      target += String(text || "");
      // 真实生产路径靠 rAF 合并到下一帧；原型把 flush 留给 end/显式调用，
      // 这样 benchmark 量到的是“每帧一次 DOM”，不是“每次 push 一次 DOM”。
    },
    flush() { paint(); },
    end() { paint(); },
    text() { return target; },
    stats() { return { writes: frames, maxWrite: maxFrame, shown: host.textContent.length }; },
  };
}
