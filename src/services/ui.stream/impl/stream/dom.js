const BLOCK_SOFT = 1200;

// 长回答按换行切 block：旧 block 滚出视口后由 content-visibility 跳过。
export function createDom(host) {
  host.textContent = "";
  const caret = document.createElement("span");
  caret.className = "stream-caret";
  caret.setAttribute("aria-hidden", "true");
  let block = null;
  let node = null;
  let blocks = 0;

  const newBlock = () => {
    block = document.createElement("div");
    block.className = "stream-block";
    node = document.createTextNode("");
    block.append(node, caret);
    host.append(block);
    blocks += 1;
  };

  const resetDom = () => {
    caret.remove();
    host.textContent = "";
    block = null;
    node = null;
    blocks = 0;
    newBlock();
  };

  // 只按换行切，且当前 block 超过软上限才切；不把普通句子硬拆成两行。
  // 切掉的那个换行由 block 边界代替，所以可见文本和单文本节点完全一致。
  const append = (text) => {
    let s = String(text || "");
    if (!s) return;
    if (!block) newBlock();
    while (s) {
      const nl = s.indexOf("\n");
      if (nl < 0) {
        // 没有换行也要切：一长串无换行正文全堆在一个 text node 里，
        // content-visibility 失效，低配机上滚动就是持续重排。
        if (node.length + s.length < BLOCK_SOFT) { node.appendData(s); return; }
        const room = Math.max(1, BLOCK_SOFT - node.length);
        node.appendData(s.slice(0, room));
        newBlock();
        s = s.slice(room);
        continue;
      }
      if (node.length + nl >= BLOCK_SOFT) {
        node.appendData(s.slice(0, nl));
        newBlock();
      } else {
        node.appendData(s.slice(0, nl + 1));
      }
      s = s.slice(nl + 1);
    }
  };

  return { caret, newBlock, resetDom, append, blocks: () => blocks };
}
