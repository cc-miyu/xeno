import { frame, cancelFrame } from "../../../lib/index.js";
import { createDom } from "./stream/dom.js";
import { paint } from "./stream/paint.js";

export function createStream(host) {
  const dom = createDom(host);
  const S = {
    target: "", shown: 0, raf: 0, closed: false, ending: false,
    destroyed: false, firstPaintDone: false,
  };
  const paintNow = () => paint(S, dom, frame);
  const kill = () => {
    if (S.raf) { cancelFrame(S.raf); S.raf = 0; }
  };
  const samePrefix = (next) => next.startsWith(S.target.slice(0, S.shown));
  const rebuild = (next) => {
    S.target = next;
    S.shown = 0;
    S.firstPaintDone = false;
    kill();
    dom.resetDom();
    if (S.ending) {
      dom.append(next);
      S.shown = next.length;
      if (S.ending) { S.closed = true; dom.caret.remove(); }
      return;
    }
    S.raf = frame(paintNow);
  };
  const kick = () => {
    if (!S.raf && !S.closed && !S.destroyed) S.raf = frame(paintNow);
  };
  dom.newBlock();

  return {
    push(t) {
      const text = String(t || "");
      if (S.destroyed || S.closed || !text) return;
      S.target += text;
      // 第一个正文片段直接落屏，不再等下一帧；后续仍按帧追赶。
      if (!S.shown && !S.raf) paintNow();
      else kick();
    },
    // 整段替换，但保留已经上屏的公共前缀；没有公共前缀才清屏重跑。
    replace(text) {
      if (S.destroyed) return;
      const next = String(text || "");
      if (!next) return;
      if (!samePrefix(next)) { rebuild(next); return; }
      S.target = next;
      kill();
      if (S.shown >= S.target.length) { if (S.ending) { S.closed = true; dom.caret.remove(); } return; }
      S.raf = frame(paintNow);
    },
    // reset 只换正文，不关流：调度器发 reset 后还会继续 push 增量。
    reset(text) {
      if (S.destroyed) return;
      const next = String(text || "");
      if (!samePrefix(next)) { rebuild(next); return; }
      S.target = next;
      kill();
      if (S.shown >= S.target.length) { if (S.ending) { S.closed = true; dom.caret.remove(); } return; }
      S.raf = frame(paintNow);
    },
    // 收尾/整段结果直接落屏，不再把最后半截按帧追；用户已经等够了。
    set(text) {
      if (S.destroyed) return;
      kill();
      S.target = String(text || "");
      S.firstPaintDone = true;
      dom.resetDom();
      dom.append(S.target);
      S.shown = S.target.length;
      if (S.ending) { S.closed = true; dom.caret.remove(); }
    },
    text: () => S.target,
    // end 只关“还能不能再来新字”，没画完的尾巴继续按帧追，不再一帧补满。
    end() {
      if (S.destroyed || S.ending) return;
      S.ending = true;
      S.closed = true;
      if (S.shown >= S.target.length) { dom.caret.remove(); return; }
      if (!S.raf) S.raf = frame(paintNow);
    },
    destroy() {
      S.destroyed = true;
      S.closed = true;
      S.ending = true;
      kill();
      S.target = "";
      S.shown = 0;
      dom.resetDom();
      host.textContent = "";
      dom.caret.remove();
    },
    blocks: dom.blocks,
  };
}
