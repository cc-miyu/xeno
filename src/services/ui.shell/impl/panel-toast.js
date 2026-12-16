import { cancelLater } from "../../../core/index.js";

// 提示层：只叠三张，新的压在下面；倒计时条走 CSS transform，不逐帧写 style。
export function createToast(env) {
  const { innerEl, toastLayer, gpu, later } = env;
  const stack = toastLayer || innerEl;
  const live = [];

  return function toast(text, kind) {
    const n = document.createElement("div");
    n.className = "toast" + (kind === "bad" ? " bad" : "");
    const body = document.createElement("span");
    body.className = "toast-text";
    body.textContent = String(text || "").slice(0, 2000);
    const bar = document.createElement("i");
    bar.className = "toast-bar";
    n.append(body, bar);
    stack.prepend(n);
    live.unshift(n);
    if (gpu) gpu.enter(n, "toast");
    let timer = 0;
    const drop = (hard) => {
      if (n._gone) return;
      n._gone = true;
      if (timer) { cancelLater(timer); timer = 0; }
      const at = live.indexOf(n);
      if (at >= 0) live.splice(at, 1);
      if (gpu && !hard) {
        gpu.exit(n, "toastOut", { duration: 240, onDone: () => n.remove() });
      } else {
        // 硬摘时取消还在跑的进入动画，别让脱离 DOM 的节点继续合成。
        if (typeof n.getAnimations === "function") n.getAnimations().forEach((a) => a.cancel());
        n.remove();
      }
    };
    n.addEventListener("click", () => drop(false));
    n._drop = drop;
    timer = later(5600, () => { timer = 0; drop(false); });
    while (live.length > 3) {
      const old = live.pop();
      if (old && old._drop) old._drop(true);
    }
  };
}
