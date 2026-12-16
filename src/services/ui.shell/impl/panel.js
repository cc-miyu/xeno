import { createTurns } from "./turns.js";
import { createPanelEvents } from "./panel-events.js";
import { createSend } from "./panel-send.js";
import { sentLine } from "./visual.js";
import { createScreen } from "./screen.js";
import { createPanelContext } from "./panel-context.js";
import { createPanelState } from "./panel-state.js";
import { createWiring } from "./panel-wiring.js";
import { autosizeInput } from "./panel-input.js";
import { later } from "../../../core/index.js";

// 面板只做装配：上下文、运行状态、turn 收尾、事件、发送、接线各自成文件。
export function mountPanel(env) {
  const ctx = createPanelContext(env);
  const state = createPanelState(ctx);
  const rememberTurn = (say) => {
    state.history.remember(state.getLastUser(), say);
  };
  const turns = createTurns({
    getCur: state.getCur,
    setCur: state.setCur,
    THINK_MAX: ctx.THINK_MAX,
    cleanArtifacts: state.cleanArtifacts,
    innerEl: ctx.innerEl,
    trimInner: state.trimInner,
    scrollEnd: ctx.scrollEnd,
    toast: state.toast,
    rememberTurn,
    setBusy: state.setBusy,
    flashDone: state.flashDone,
    setDot: state.setDot,
    getState: state.getState,
    errBox: state.errBox,
  });
  const screen = createScreen({
    inputEl: ctx.inputEl, innerEl: ctx.innerEl, trimInner: state.trimInner, scrollEnd: ctx.scrollEnd,
    bubble: state.bubble, skeleton: state.skeleton, createStream: env.stream.createStream, request: ctx.client.request,
    isBusy: state.isBusy,
    setBusy: state.setBusy,
    setCur: state.setCur,
    setLastUser: state.setLastUser,
    toast: state.toast,
    dismissWelcome: ctx.dismissWelcome,
    model: () => ctx.pickEl.value || "",
    waitMs: state.turnWait,
    // 识屏的 request 兜底也走同一套收尾，事件丢了也不会少动作条/history。
    finish: turns.finishTurn,
    fail: turns.failTurn,
  });
  const events = createPanelEvents({
    getCur: state.getCur,
    clearPlaceholder: state.clearPlaceholder,
    scrollEnd: ctx.scrollEnd,
    getState: state.getState,
    gpu: ctx.gpu,
    THINK_MAX: ctx.THINK_MAX,
    toolChip: state.toolChip,
    toast: state.toast,
    finishTurn: turns.finishTurn,
    failTurn: turns.failTurn,
  });
  Object.keys(events).forEach((k) => ctx.client.on(k, events[k]));

  const send = createSend({
    inputEl: ctx.inputEl, prewarm: state.prewarm, autosizeInput, follow: ctx.follow,
    bubble: state.bubble, innerEl: ctx.innerEl, sentLine, trimInner: state.trimInner,
    setLastUser: state.setLastUser,
    waitLine: state.waitLine, createStream: env.stream.createStream,
    getCur: state.getCur,
    setCur: state.setCur,
    setBusy: state.setBusy, setDot: state.setDot, pickEl: ctx.pickEl, client: ctx.client,
    history: state.history, turnWait: state.turnWait,
    isBusy: state.isBusy,
    dismissWelcome: ctx.dismissWelcome, clearPlaceholder: state.clearPlaceholder,
    finishTurn: turns.finishTurn, failTurn: turns.failTurn, later,
  });
  const wiring = createWiring({
    ctx: Object.assign({}, ctx, { createSettings: env.settings.createSettings }),
    state, screen, send,
  });
  return { client: wiring.client, send: wiring.send };
}
