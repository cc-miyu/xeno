// 一帧只碰一次 DOM：所有 delta 先进 target，再按帧把可见长度往前推。
// 长文不能按 backlog 的 1/3 或几千字整批落屏；每帧最多 32 字，短 backlog 按 1/16 追赶。
const MAX_CHARS = 32;

function donePaint(S, dom) {
  if (S.ending) {
    S.closed = true;
    dom.caret.remove();
  }
}

export function paint(S, dom, schedule) {
  S.raf = 0;
  if (S.destroyed) return;
  const n = S.target.length;
  const left = n - S.shown;
  if (left <= 0) { donePaint(S, dom); return; }

  // 首字只落 1 个，先把“看见第一个字”压到当前任务末尾。
  // 后续每帧最多 32 字；只有 backlog 很小时才按 1/16 慢慢追。
  const first = !S.shown && !S.firstPaintDone;
  if (first) S.firstPaintDone = true;
  const step = first ? 1 : Math.min(left, MAX_CHARS, Math.max(1, Math.ceil(left / 16)));
  let end = S.shown + step;
  // 不把 UTF-16 代理对劈成半截，避免 emoji 闪一帧乱码。
  const last = S.target.charCodeAt(end - 1);
  let held = false;
  if (last >= 0xd800 && last <= 0xdbff) {
    if (end < S.target.length) {
      // 已经吃满 32 字时不能再为了补低代理扩到 33 字；把高代理留到下一帧。
      if (step >= MAX_CHARS) end -= 1;
      else end += 1;
    } else { end = Math.max(S.shown, end - 1); held = true; }
  }
  if (end <= S.shown) {
    // 只到高代理：先不落屏，也不排下一帧；等下一块低代理进来再 kick。
    if (held) return;
    end = Math.min(S.target.length, S.shown + 1);
    dom.append(S.target.slice(S.shown, end));
    S.shown = end;
    if (S.shown < n) S.raf = schedule(() => paint(S, dom, schedule));
    else donePaint(S, dom);
    return;
  }
  dom.append(S.target.slice(S.shown, end));
  S.shown = end;
  if (held) return;
  if (S.shown < n) S.raf = schedule(() => paint(S, dom, schedule));
  else donePaint(S, dom);
}
