import { collectSettings, fillSettings } from "./fields.js";
import { SETTINGS_HTML } from "./markup.js";
import { createKeys } from "./settings/keys.js";
import { createTabs } from "./settings/tabs.js";
import { createJelly } from "./settings/jelly.js";
import { createReveal } from "./settings/reveal.js";
import { createSave } from "./settings/save.js";
import { createDrawer } from "./settings/drawer.js";

// 设置面板只做装配：钥匙、页签、胶囊、保存、抽屉各自成文件。
export function createSettings(root, ctx) {
  const api = ctx.bus;
  const el = document.createElement("div");
  el.className = "drawer";
  el.innerHTML = SETTINGS_HTML;
  root.appendChild(el);

  const q = (s) => el.querySelector(s);
  const input = (k) => q('[data-k="' + k + '"]');
  const ind = q("[data-ind]");
  const tabsEl = q("[data-tabs]");
  const panes = Array.from(el.querySelectorAll("[data-pane]"));
  const bodyEl = q(".body");
  const keysBox = q("[data-key-fields]");
  const { renderKeys, fields } = createKeys({ el, keysBox });
  const { showTab, moveInd, getTab } = createTabs({ el, tabsEl, panes, bodyEl, ind, ctx });
  const jelly = createJelly(q);
  const panel = {
    el, q, input, api, ctx, renderKeys, jelly,
    getTab, showTab, moveInd,
  };
  const fills = (state) => fillSettings(panel, state);
  const collect = () => collectSettings(panel);
  const win = el.ownerDocument.defaultView;
  const startReveal = createReveal({ bodyEl, getFields: fields, win });
  createSave({ q, api, ctx, fills, collect });
  const { open, close } = createDrawer({ el, q, ctx, fills, startReveal, moveInd, getTab });
  return { el, open, close };
}
