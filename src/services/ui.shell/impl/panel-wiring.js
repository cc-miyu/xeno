import { later } from "../../../core/index.js";
import { prefillInput, wireInputSubmit } from "./panel-input.js";
import { wireHotkeys } from "./panel-keys.js";
import { writePanelCache } from "./panel-cache.js";
import { createPanelBoot } from "./panel-boot.js";
import { createActionDeck } from "./panel-actions.js";

// 设置抽屉的展开定位：把齿轮在面板里的相对位置写成 CSS 变量，抽屉从齿轮处展开。
function openSettings(app, gear, settings, state) {
  const gr = gear.getBoundingClientRect();
  const ar = app.getBoundingClientRect();
  app.style.setProperty("--ox", ((gr.left + gr.width / 2 - ar.left) / Math.max(1, ar.width) * 100).toFixed(1) + "%");
  app.style.setProperty("--oy", ((gr.top - ar.top) / Math.max(1, ar.height) * 100).toFixed(1) + "%");
  gear.classList.add("on");
  settings.open(state);
}

// 模型下拉的填充规则只留一份：保留用户当前选择，坏掉的模型置灰。
function createFillModels(pickEl, onFilled) {
  return (state) => {
    const keep = pickEl.value;
    pickEl.innerHTML = "";
    state.pool.forEach((m) => {
      const op = document.createElement("option");
      op.value = m.ref;
      op.dataset.label = m.label;
      if (m.bad) op.dataset.bad = "1";
      op.textContent = m.label + (m.bad ? " · 冷却" : "");
      if (m.bad) op.setAttribute("disabled", "");
      pickEl.appendChild(op);
    });
    const alive = state.pool.filter((m) => (m.usable === undefined ? !m.bad : m.usable));
    const wantMain = String(state.cfg.mainModel || "").trim();
    const main = wantMain && state.pool.some((m) => m.ref === wantMain && !m.bad) ? wantMain : "";
    const first = main || (alive[0] ? alive[0].ref : (state.pool[0] ? state.pool[0].ref : ""));
    const okKeep = Array.from(pickEl.options).some((o) => o.value === keep && !o.disabled);
    pickEl.value = okKeep ? keep : first;
    if (onFilled) onFilled();
  };
}

// 面板接线：发送按钮、输入法、启动、设置、动作条、命令面板与快捷键。
export function createWiring({ ctx, state, screen, send }) {
  const { app, gpu, win, doc, client, inputEl, sendEl, pickEl, gearEl, dockSettings, visionEl, paletteBtn, palette, panelVersion, log } = ctx;
  const { setState, isBusy, getState, getCur, toast, errBox } = state;

  // 停止只有一个所有者：先收本地这一轮，再通知后台。三处入口共用，
  // 避免一处补了 screen.stop、另一处只发请求，留下半停状态。
  const requestStop = () => {
    if (!isBusy()) return;
    screen.stop();
    // 带 turnId 只停自己这一轮：空参数会落到 stopAll，另一个窗口正在跑的轮次也被杀。
    const cur = getCur();
    const id = cur && cur.turnId;
    client.request("stop", id ? { turnId: id } : {}, 3000).catch(() => {});
  };

  sendEl.addEventListener("click", () => {
    if (isBusy()) requestStop();
    else send();
  });
  // 输入法回车、量高、停顿预热都在 panel-input 收口，这里只给 send。
  wireInputSubmit(inputEl, { send, prewarm: state.prewarm });
  const fillModels = createFillModels(pickEl, () => ctx.modelPicker.sync());
  let stateReady = false;
  const boot = createPanelBoot({
    client, win, version: panelVersion, fillModels, toast, errBox,
    onState: (s, fresh) => { setState(s); if (fresh) stateReady = true; },
  });
  let settings = null;
  const getSettings = () => settings || (settings = ctx.createSettings(app, {
    bus: { request: client.request },
    gpu,
    waits: () => (getState() && getState().waits) || [],
    onClose: () => gearEl.classList.remove("on"),
    onSaved: async () => {
      try {
        const state2 = await client.request("state", {}, 5000);
        setState(state2);
        stateReady = true;
        fillModels(state2);
        writePanelCache(win, panelVersion, state2);
      } catch (e) {
        // 保存已经成功；刷新失败只影响界面状态，要留下可诊断痕迹。
        log.warn("settings state refresh failed", {
          stage: "settings-save", code: (e && e.code) || "E_INTERNAL", traceId: (e && e.traceId) || "",
        });
      }
      toast("保存了 · 这一路 " + ((getState() && getState().cfg.lanes) || []).length + " 个");
    },
  }));
  const showSettings = (s) => openSettings(app, gearEl, getSettings(), s);
  const deck = createActionDeck({
    inputEl, pickEl, onPrefill: (text) => prefillInput(inputEl, text),
    onVision: () => { screen(); },
    onSettings: () => gearEl.click(),
    onJump: () => { ctx.follow.jump(); },
    isBusy,
    onStop: requestStop,
  });
  const openPalette = () => {
    if (palette) palette.open(deck.items(), paletteBtn);
  };
  paletteBtn.addEventListener("click", openPalette);
  wireHotkeys(doc, {
    openPalette,
    paletteOpen: () => !!(palette && palette.isOpen()),
    settingsOpen: () => !!(settings && settings.el.classList.contains("on")),
    closeSettings: () => { if (settings) settings.close(); },
    focusInput: () => inputEl.focus({ preventScroll: true }),
    isBusy,
    stop: requestStop,
  });
  gearEl.addEventListener("click", () => {
    if (stateReady && getState()) showSettings(getState());
    else client.request("state", {}, 5000).then((s) => {
      setState(s);
      stateReady = true;
      showSettings(s);
    }).catch(() => toast("读不到设置", "bad"));
  });
  dockSettings.addEventListener("click", () => gearEl.click());
  visionEl.addEventListener("click", screen);
  gpu.bindPress(app);
  const idle = (fn) => {
    if (typeof win.requestIdleCallback === "function") return win.requestIdleCallback(fn, { timeout: 1800 });
    return later(700, fn);
  };
  boot().then(() => {
    // 模型菜单是高频入口，空闲时先建好隐藏列表；设置抽屉低频且节点多，不在启动时预建。
    if (stateReady) idle(() => { ctx.modelPicker.prepare(); });
  });
  return { client, send, fillModels };
}
