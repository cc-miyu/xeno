import { aiHead, meAvatar } from "./visual.js";
import { brief } from "../../../lib/index.js";

export function createBubbles(env) {
  const { innerEl, trimInner, scrollEnd, push, flip, gpu } = env;

  const bubble = (who, text) => {
    const n = document.createElement("div");
    n.className = "bubble " + who;
    if (text) n.textContent = text;
    if (who === "ai") {
      const head = aiHead();
      n.appendChild(head.el);
      n._head = head.state;
    }
    if (who === "me") {
      const row = document.createElement("div");
      row.className = "me-row";
      row.append(n, meAvatar());
      innerEl.appendChild(row);
    } else {
      innerEl.appendChild(n);
    }
    trimInner();
    scrollEnd();
    // AI 气泡马上要接流式正文：入场只留 220ms，减少“合成层还在动、文字已在长”的重叠窗口。
    const fast = gpu && gpu.profile && gpu.profile().low;
    if (gpu) gpu.enter(n, who === "me" ? "bubbleMe" : "bubbleAi", who === "ai" ? { duration: fast ? 110 : 220 } : undefined);
    return n;
  };

  const skeleton = () => {
    const n = document.createElement("div");
    n.className = "skeleton";
    n.innerHTML = "<i></i><i></i><i></i>";
    if (gpu) gpu.enter(n, "rise", { duration: gpu.profile && gpu.profile().low ? 120 : 240 });
    return n;
  };

  // 4.0 的“等首字”标记：7px 小方块 + 秒数。只在等待期存在。
  const waitLine = () => {
    const n = document.createElement("div");
    n.className = "m-wait";
    n.setAttribute("role", "status");
    n.innerHTML = '<span class="m-wait-cell" aria-hidden="true"></span><span>等待第一个字</span><span class="m-wait-secs" aria-hidden="true">0.0s</span>';
    if (gpu) gpu.enter(n, "rise", { duration: gpu.profile && gpu.profile().low ? 90 : 160 });
    return n;
  };

  const toolChip = (name, args) => {
    const n = document.createElement("div");
    n.className = "tool run";
    n.innerHTML = '<span class="nm"></span><span class="tx">跑着…</span>';
    n.querySelector(".nm").textContent = name;
    const prev = innerEl.lastElementChild;
    innerEl.appendChild(n);
    trimInner();
    scrollEnd();
    if (gpu) gpu.enter(n, "chip");
    if (prev && prev.classList && prev.classList.contains("tool")) push(prev, 3);
    let back = false;
    const nm0 = n.querySelector(".nm");
    const tx0 = n.querySelector(".tx");
    n.addEventListener("click", () => {
      if (!nm0 || !tx0) return;
      back = !back;
      const nm = nm0;
      const tx = tx0;
      flip(n, () => {
        if (back) {
          nm.textContent = "参数";
          tx.textContent = args ? brief(args, 60) : "（没有参数）";
        } else {
          nm.textContent = name;
          tx.textContent = n.dataset.ret || "跑着…";
        }
      });
    });
    return n;
  };

  const errBox = (code, message) => {
    const n = document.createElement("div");
    n.className = "err-box";
    const c = document.createElement("span");
    c.className = "code";
    c.textContent = code || "";
    n.appendChild(c);
    n.appendChild(document.createTextNode(String(message || "").slice(0, 20000)));
    innerEl.appendChild(n);
    trimInner();
    scrollEnd();
    if (gpu) gpu.enter(n, "error");
    return n;
  };

  return { bubble, skeleton, waitLine, toolChip, errBox };
}
