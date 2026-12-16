import { safeCall } from "../../../core/index.js";

// 危险动作的确认框。执行器在后台停在 await 上，这里必须把“谁、要做什么”
// 摆到用户眼前，而不是让工具默默失败。确认和取消都回后台一次。
export function createConfirm(env) {
  const { root, innerEl, gpu } = env;
  const layer = root || innerEl || (typeof document !== "undefined" ? document.body : null);

  return function confirm(info, answer) {
    const last = document.activeElement;
    const scrim = document.createElement("div");
    scrim.className = "confirm-scrim";
    const card = document.createElement("div");
    card.className = "confirm-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    const head = document.createElement("div");
    head.className = "confirm-head";
    head.textContent = "需要你确认";
    const body = document.createElement("div");
    body.className = "confirm-body";
    const what = document.createElement("p");
    what.className = "confirm-what";
    what.textContent = String((info && info.text) || "这一步会改动页面或数据，确认继续吗？");
    const hint = document.createElement("p");
    hint.className = "confirm-hint";
    hint.textContent = [(info && info.name) || "", (info && info.args) || ""].filter(Boolean).join(" · ");
    body.append(what, hint);
    const row = document.createElement("div");
    row.className = "confirm-row";
    const no = document.createElement("button");
    no.type = "button";
    no.className = "confirm-no";
    no.textContent = "取消";
    const yes = document.createElement("button");
    yes.type = "button";
    yes.className = "confirm-yes";
    yes.textContent = "继续";
    row.append(no, yes);
    const headId = "confirm-head-" + Math.random().toString(36).slice(2, 7);
    const bodyId = "confirm-body-" + Math.random().toString(36).slice(2, 7);
    head.id = headId;
    body.id = bodyId;
    card.setAttribute("aria-labelledby", headId);
    card.setAttribute("aria-describedby", bodyId);
    card.append(head, body, row);
    scrim.appendChild(card);
    layer.appendChild(scrim);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      scrim.remove();
      if (last && typeof last.focus === "function") safeCall(() => last.focus({ preventScroll: true }));
      if (typeof answer === "function") answer(ok);
    };
    no.addEventListener("click", () => finish(false));
    yes.addEventListener("click", () => finish(true));
    scrim.addEventListener("click", (e) => { if (e.target === scrim) finish(false); });
    card.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        // 确认框自己消费 Esc；否则全局快捷键会以为用户要停掉整轮任务。
        e.stopPropagation();
        finish(false);
        return;
      }
      if (e.key !== "Tab") return;
      // 危险动作确认必须把焦点锁在“取消/继续”两键里，Tab 不能跑到背景面板。
      const ring = [no, yes];
      const at = ring.indexOf(card.ownerDocument.activeElement);
      const dir = e.shiftKey ? -1 : 1;
      e.preventDefault();
      e.stopPropagation();
      ring[(at + dir + ring.length) % ring.length].focus();
    });
    safeCall(() => no.focus({ preventScroll: true }));
    if (gpu) gpu.enter(card, "rise", { duration: 180 });
  };
}
