import { later, cancelLater } from "../../../core/index.js";
import { frame } from "../../../lib/index.js";

// 输入坞的尺寸只在这里算；面板、快捷动作共用同一套高度规则。
// 每帧最多量一次：连打时不再每个 keydown 都强制一次同步布局。
let sizing = 0;
export function autosizeInput(inputEl) {
  if (!inputEl || sizing) return;
  sizing = frame(() => {
    sizing = 0;
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(140, inputEl.scrollHeight) + "px";
  });
}

export function prefillInput(inputEl, text) {
  inputEl.value = text;
  autosizeInput(inputEl);
  inputEl.focus();
}

// 输入停顿 260ms 后预热稳定前缀。去重放在这里，避免每个按键都打一枪；
// 只发 1 个 token，失败完全不打断输入。
export function createPrewarm(opts) {
  let timer = 0;
  let last = "";
  const cancel = () => {
    if (timer) { cancelLater(timer); timer = 0; }
  };
  const schedule = () => {
    cancel();
    const text = String(opts.inputEl.value || "").trim();
    if (!text || text === last || text.length < 2 || opts.isBusy()) return;
    const state = opts.getState();
    if (!state || !state.cfg || state.cfg.prewarm === false) return;
    timer = later(260, () => {
      timer = 0;
      const now = String(opts.inputEl.value || "").trim();
      if (!now || now === last || now.length < 2 || opts.isBusy()) return;
      last = now;
      const asked = now;
      opts.request("prewarm", { text: asked, model: opts.model() }, 9000).catch(() => {
        if (last === asked) last = "";
      });
    });
  };
  return {
    schedule,
    cancel() { cancel(); last = ""; },
  };
}

// 输入法回车、输入即量高、停顿预热都在这里收口；panel.js 只拿 send。
export function wireInputSubmit(inputEl, opts) {
  const o = opts || {};
  const nav = inputEl.ownerDocument && inputEl.ownerDocument.defaultView
    && inputEl.ownerDocument.defaultView.navigator;
  // Firefox 在 compositionend 后不会补发一次 Enter；500ms 的防重窗口只会
  // 把“选完中文立刻回车”吞掉。只在 Safari/旧 WebKit 保留这道保险。
  const imeGuard = nav && /Firefox/i.test(String(nav.userAgent || "")) ? 0 : 500;
  let composing = false;
  let composeAt = 0;
  inputEl.addEventListener("compositionstart", () => { composing = true; });
  inputEl.addEventListener("compositionend", () => {
    composing = false;
    composeAt = Date.now();
  });
  // 输入法在失焦/面板切换时可能不补 compositionend，留下 composing=true
  // 会让回车永久发不出去。失焦时无条件复位。
  inputEl.addEventListener("blur", () => { composing = false; });
  inputEl.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey) return;
    if (composing || e.isComposing || e.keyCode === 229) return;
    if (imeGuard && Date.now() - composeAt < imeGuard) { e.preventDefault(); return; }
    e.preventDefault();
    if (typeof o.send === "function") o.send();
  });
  inputEl.addEventListener("input", () => {
    autosizeInput(inputEl);
    if (o.prewarm && typeof o.prewarm.schedule === "function") o.prewarm.schedule();
  });
}
