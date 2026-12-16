import { nextFrames } from "../../../lib/index.js";

const CHECK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 8.3 L6.8 11.3 L12.4 5.2"/></svg>';

// 设置数据填充：钥匙、等待档、候选数、模型池、核显状态。
export function fillSettings(p, state) {
  const { el, q, input, api, ctx } = p;
  p.renderKeys(state.providers);
  Array.from(el.querySelectorAll("[data-key-field]")).forEach((f) => {
    f.value = state.cfg[f.dataset.k] || "";
  });

  const waits = (typeof ctx.waits === "function" ? ctx.waits() : (ctx.waits || []));
  const found = waits.findIndex((w) => Number(w.requestMs) === Number(state.cfg.requestMs));
  const wi = found >= 0 ? found : Math.min(1, Math.max(0, waits.length - 1));
  const range = input("waitIndex");
  range.max = String(Math.max(0, waits.length - 1));
  range.value = String(wi);
  const paintWait = () => {
    const max = Math.max(1, waits.length - 1);
    const raw = Math.max(0, Math.min(max, Number(range.value) || 0));
    const i = Math.round(raw);
    const w = waits[i] || waits[0] || { label: "" };
    q("[data-val]").textContent = w.label;
    range.style.setProperty("--p", (raw / max).toFixed(3));
  };
  range.oninput = paintWait;
  // 拖动时轨道连续跟手；松手才落到最近的档位，避免“一格一格”跳。
  range.onchange = () => {
    range.value = String(Math.round(Number(range.value) || 0));
    paintWait();
  };
  paintWait();

  const gpuLine = q("[data-gpu-status]");
  if (gpuLine) {
    gpuLine.textContent = "探测中…";
    api.request("gpu", {}, 4000).then((info) => {
      const x = info || {};
      if (x.available === false) {
        gpuLine.textContent = "不可用：" + String(x.reason || "WebGL 没起来") + "；识屏会回退 Canvas2D";
      } else {
        const kind = x.hardware ? "硬件核显" : "WebGL（软件/未确认核显）";
        gpuLine.textContent = kind + " · " + String(x.api || "webgl") + " · " + String(x.renderer || "renderer 未知").slice(0, 90);
      }
    }).catch(() => { gpuLine.textContent = "探测失败；识屏会回退 Canvas2D"; });
  }

  p.jelly.setJelly(state.cfg.showThink !== false);
  p.jelly.setThink(state.cfg.think === "on");
  p.jelly.setPrewarm(state.cfg.prewarm !== false);
  p.jelly.setLocalFast(state.cfg.localFast !== false);
  const rl = input("candidates");
  rl.value = String(Math.max(1, Math.min(4, Number(state.cfg.candidates) || 1)));
  const paintRace = () => {
    const raw = Math.max(1, Math.min(4, Number(rl.value) || 1));
    const n = Math.round(raw);
    q("[data-val2]").textContent = n <= 1 ? "只用主模型" : "主 + " + (n - 1) + " 备用";
    rl.style.setProperty("--p", ((raw - 1) / 3).toFixed(3));
  };
  rl.oninput = paintRace;
  rl.onchange = () => {
    rl.value = String(Math.round(Number(rl.value) || 1));
    paintRace();
  };
  paintRace();

  const pool = q("[data-pool]");
  // 先在外面的 fragment 里把行搭完，再一次换进 DOM；不逐行触发插入/布局。
  const frag = document.createDocumentFragment();
  state.pool.forEach((m) => {
    const row = document.createElement("div");
    row.className = "row2" + (m.bad ? " down" : "");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "cb";
    cb.checked = m.checked !== undefined ? !!m.checked : false;
    cb.dataset.ref = m.ref;
    const box = document.createElement("span");
    box.className = "cbox" + (cb.checked ? " on" : "");
    box.innerHTML = CHECK_SVG;
    cb.addEventListener("change", () => box.classList.toggle("on", cb.checked));
    const nm = document.createElement("span");
    nm.className = "nm";
    nm.textContent = m.label;
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = m.bad ? "冷却中" : (m.prov === "oc" ? (m.free === false ? "本机付费" : "本机免费") : m.caps.includes("tools") ? "云端免费·工具" : "云端免费");
    row.append(cb, box, nm, tag);
    row.addEventListener("click", (e) => {
      const t = e.target;
      if (!t || t === cb || typeof t.closest !== "function") return;
      if (t.closest(".cbox") || t.closest(".nm")) cb.click();
    });
    frag.appendChild(row);
  });
  pool.replaceChildren(frag);
  p.showTab(p.getTab(), false);
  nextFrames(() => p.moveInd(p.getTab(), false), 1);
}

export function collectSettings(p) {
  const { el, input, ctx } = p;
  const lanes = Array.from(el.querySelectorAll("[data-ref]"))
    .filter((cb) => cb.checked)
    .map((cb) => cb.dataset.ref);
  const keys = {};
  Array.from(el.querySelectorAll("[data-key-field]")).forEach((f) => {
    keys[f.dataset.k] = f.value.trim();
  });
  const waits = (typeof ctx.waits === "function" ? ctx.waits() : (ctx.waits || []));
  const wi = Math.round(Number(input("waitIndex").value) || 0);
  const w = waits[wi] || waits[1] || waits[0];
  return {
    ...keys,
    requestMs: w ? w.requestMs : 20000,
    turnMs: w ? w.turnMs : 300000,
    showThink: p.jelly.showThink,
    think: p.jelly.thinkOn ? "on" : "off",
    prewarm: p.jelly.prewarmOn,
    localFast: p.jelly.localFastOn,
    candidates: Math.round(Number(input("candidates").value) || 1),
    lanes,
  };
}
