import { later, cancelLater } from "../../../core/index.js";
import { present } from "../../../lib/errors/index.js";
import { createToast } from "./panel-toast.js";
import { createBubbles } from "./panel-bubbles.js";
import { createConfirm } from "./panel-confirm.js";
import { autosizeInput, createPrewarm } from "./panel-input.js";
import { wireQuickDock } from "./panel-quick.js";
import { createHistory } from "./history.js";

// 后台只 boot 一次，health 里躺的是原始异常（例如 Firefox 的
// “NetworkError when attempting to fetch resource.”）。原样甩到顶栏，用户看到的是
// 一句英文，既不知道哪条线坏了，也不知道下一步做什么。这里把 stage 换成“谁的”，
// 把 code 换成错误表里的中文标题，原始报错降到 title——一行说清，细节悬停。
const STAGE_TEXT = { oc: "本机 OpenCode", config: "配置", boot: "启动" };

// 只有 code 或 message 至少有一个才算真错误：空对象不该在顶栏占一行。
const isErr = (err) => !!(err && (err.code || err.message));

export function healthText(err) {
  if (!isErr(err)) return "";
  const p = present(err);
  return "后台：" + (STAGE_TEXT[err.stage] || "出错") + " · " + p.title;
}

export function healthTitle(err) {
  if (!isErr(err)) return "";
  const p = present(err);
  return [err.stage, p.code, err.message, p.tip].filter(Boolean).join(" · ");
}

// 面板 DOM 只做装配：提示、气泡、确认框各自成文件。
export function createDom(env) {
  const toast = createToast(env);
  const { bubble, skeleton, waitLine, toolChip, errBox } = createBubbles(env);
  const confirm = createConfirm(env);
  return { toast, bubble, skeleton, waitLine, toolChip, errBox, confirm };
}

// 面板运行状态：当前 turn、busy、上一轮用户输入、DOM 上限与发送前预热。
export function createPanelState(ctx) {
  const { innerEl, toastLayer, app, gpu, push, flip, MAX_ITEMS, THINK_MAX, inputEl, pickEl, sendEl, dotEl, healthEl, palette, client, announce, scrollEnd } = ctx;
  let lastState = null;
  let busy = false;
  let cur = null;
  let lastUser = "";
  const history = createHistory();

  const renderHealth = (state) => {
    if (!healthEl) return;
    const err = state && state.health && state.health.lastError;
    if (!err) {
      healthEl.hidden = true;
      healthEl.textContent = "";
      healthEl.removeAttribute("title");
      return;
    }
    healthEl.hidden = false;
    healthEl.textContent = healthText(err);
    healthEl.title = healthTitle(err);
  };

  // 侧栏会开一整天。DOM 不能只增不减：超过上限就把最老的消息节点摘掉。
  const trimInner = () => {
    while (innerEl.children.length > MAX_ITEMS) {
      const first = innerEl.firstElementChild;
      if (!first || (cur && first === cur.bubble)) break;
      first.remove();
    }
  };
  const { toast, bubble, skeleton, waitLine, toolChip, errBox, confirm } = createDom({
    innerEl, toastLayer, root: app, trimInner, scrollEnd, later, push, flip, gpu,
  });
  // 后台执行器在危险动作前会发 confirm，等这里回一个 ok 才继续。
  client.on("confirm", (a) => {
    confirm(a, (ok) => {
      client.request("confirm", { id: a && a.id, ok }, 4000).catch(() => {});
    });
  });
  const prewarm = createPrewarm({
    inputEl,
    request: (op, args, ms) => client.request(op, args, ms),
    getState: () => lastState,
    isBusy: () => busy,
    model: () => pickEl.value || "",
  });
  // 底栏胶囊与首屏入口共用 panel-quick 的 prefill 路径；busy 时一律不写输入框。
  wireQuickDock({ app, inputEl, autosizeInput, prewarm, isBusy: () => busy, closePalette: palette && palette.close });
  const clearPlaceholder = () => {
    if (!cur) return;
    if (cur.waitTimer) { cancelLater(cur.waitTimer); cur.waitTimer = 0; }
    if (cur.skel) { cur.skel.remove(); cur.skel = null; }
  };
  // 失败/超时也必须把等待标记和“思考中”摘掉，长会话里会越堆越重。
  const cleanArtifacts = () => {
    clearPlaceholder();
    innerEl.querySelectorAll(".skeleton, .thinking, .m-wait").forEach((n) => n.remove());
    innerEl.querySelectorAll(".tool.run").forEach((n) => n.classList.remove("run"));
  };
  const setDot = (state) => { dotEl.className = "dot" + (state ? " " + state : ""); };
  let doneTimer = 0;
  const flashDone = () => {
    sendEl.classList.add("done");
    if (doneTimer) cancelLater(doneTimer);
    doneTimer = later(460, () => { doneTimer = 0; sendEl.classList.remove("done"); });
  };
  const setBusy = (on) => {
    busy = on;
    sendEl.classList.toggle("stop", on);
    if (on) { sendEl.classList.remove("done"); if (doneTimer) { cancelLater(doneTimer); doneTimer = 0; } }
    sendEl.setAttribute("aria-label", on ? "停止" : "发送");
    sendEl.title = on ? "停止" : "发送";
    app.setAttribute("aria-busy", on ? "true" : "false");
    setDot(on ? "" : "idle");
    announce(on ? "正在回答。按发送键可停止。" : "回答完成。");
  };
  const turnWait = () => Number(lastState && lastState.cfg && lastState.cfg.turnMs) > 0
    ? Number(lastState.cfg.turnMs) + 8000 : 308000;

  return {
    getState: () => lastState,
    setState: (v) => { lastState = v; renderHealth(v); },
    isBusy: () => busy,
    setBusy,
    getCur: () => cur,
    setCur: (v) => { cur = v; },
    getLastUser: () => lastUser,
    setLastUser: (v) => { lastUser = v; },
    history, prewarm, trimInner, toast, bubble, skeleton, waitLine, toolChip, errBox,
    clearPlaceholder, cleanArtifacts, setDot, flashDone, turnWait,
  };
}
