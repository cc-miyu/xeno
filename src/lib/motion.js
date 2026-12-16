export function ripple(el, ev) {
  if (!el || !el.getBoundingClientRect) return;
  const ok = ["send", "icon-btn", "row2", "tab", "jelly"].some((c) => el.classList.contains(c));
  if (!ok) return;
  // 水波是纯装饰。用户开了“减少动效”就不画——不是换个短一点的动画，是不出现。
  const view = el.ownerDocument && el.ownerDocument.defaultView;
  if (view && typeof view.matchMedia === "function" && view.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const x = (Number(ev.clientX) || r.left + r.width / 2) - r.left;
  const y = (Number(ev.clientY) || r.top + r.height / 2) - r.top;
  const d = Math.max(
    Math.hypot(x, y),
    Math.hypot(r.width - x, y),
    Math.hypot(x, r.height - y),
    Math.hypot(r.width - x, r.height - y),
  ) * 2;
  const s = document.createElement("span");
  s.className = "ripple";
  s.style.width = d + "px";
  s.style.height = d + "px";
  s.style.left = x - d / 2 + "px";
  s.style.top = y - d / 2 + "px";
  el.appendChild(s);
  s.animate(
    [
      { transform: "translate3d(0,0,0) scale(0)", opacity: 0.5 },
      { transform: "translate3d(0,0,0) scale(1)", opacity: 0 },
    ],
    { duration: 430, easing: "cubic-bezier(.2,.8,.2,1)" },
  ).onfinish = () => s.remove();
}

export function glide(el, opt) {
  const o = opt || {};
  const bar = el.querySelector("[data-grab]") || el;
  let dragging = false;
  let y0 = 0;
  let dy = 0;
  let t0 = 0;

  const set = (v) => {
    dy = Math.max(0, v);
    el.style.setProperty("--dy", dy + "px");
    el.style.setProperty("--squash", Math.min(1, dy / 220).toFixed(3));
    el.classList.add("drag");
  };

  bar.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    dragging = true;
    y0 = e.clientY;
    t0 = performance.now();
    set(0);
    try { bar.setPointerCapture(e.pointerId); } catch (err) { /* best-effort：没有指针捕获也能拖 */ }
  });

  bar.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const h = el.getBoundingClientRect().height || 1;
    let v = e.clientY - y0;
    if (v > h * 0.30 && v < h * 0.46) v = h * 0.30 + (v - h * 0.30) * 0.25;
    set(v);
  });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    const v = dy / Math.max(1, performance.now() - t0);
    const h = el.getBoundingClientRect().height || 1;
    const over = dy > h * 0.42 || v > 0.55;
    el.classList.remove("drag");
    if (!over) {
      el.style.setProperty("--dy", "0px");
      el.style.setProperty("--squash", "0");
      return;
    }
    el.style.setProperty("--dy", h + 40 + "px");
    el.style.setProperty("--squash", "1");
    if (o.onClose) o.onClose();
  };
  bar.addEventListener("pointerup", end);
  bar.addEventListener("pointercancel", end);
}

export function push(el, px) {
  if (!el || typeof el.animate !== "function") return;
  el.animate(
    [
      { transform: "translate3d(0,0,0)" },
      { transform: "translate3d(0," + (-px) + "px,0)", offset: 0.4 },
      { transform: "translate3d(0,0,0)" },
    ],
    { duration: 260, easing: "cubic-bezier(.22,1,.36,1)" },
  );
}

export function flip(el, mid, done) {
  if (!el) return;
  // 2D 交换而不是 rotateY：不建 preserve-3d 上下文，也不让 HD610 去插值 3D 面。
  el.animate(
    [
      { opacity: 1, transform: "translate3d(0,0,0)" },
      { opacity: 0, transform: "translate3d(0,-2px,0)" },
    ],
    { duration: 110, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" },
  ).onfinish = () => {
    if (mid) mid();
    el.animate(
      [
        { opacity: 0, transform: "translate3d(0,2px,0)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 170, easing: "cubic-bezier(.2,.8,.2,1)" },
    ).onfinish = () => { if (done) done(); };
  };
}

// 低层合成原语：只把关键帧交给浏览器合成线程，不做业务判断。
// ui.gpu 负责策略、预设、临时提层和生命周期；这里只负责执行。
export function play(el, frames, opt) {
  if (!el || typeof el.animate !== "function") return null;
  return el.animate(frames, opt || {});
}

export function frame(fn) {
  return requestAnimationFrame(fn);
}

export function cancelFrame(id) {
  if (id) cancelAnimationFrame(id);
}

export function nextFrames(fn, n) {
  const left = n === undefined ? 2 : n;
  const step = (i) => {
    if (i <= 0) { fn(); return; }
    requestAnimationFrame(() => step(i - 1));
  };
  step(left);
}
