import { createPickerBuild } from "./model-picker-build.js";
import { wirePickerEvents } from "./model-picker-events.js";

// 模型选择的弹出层：原生 select 在 Firefox 里是系统菜单，没法做过渡，
// 这里只把“选择”留成一份真值，显示和键盘都走这个可动画的 listbox。
export function createModelPicker({ root, select, gpu }) {
  const doc = root.ownerDocument;
  const trigger = root.querySelector("[data-model-open]");
  const label = root.querySelector("[data-model-label]");
  const menu = root.querySelector("[data-model-menu]");
  const list = root.querySelector("[data-model-list]");
  if (!trigger || !menu || !list || !select) return { sync() {}, close() {}, isOpen: () => false };

  let open = false;
  let built = false;
  const builder = createPickerBuild({ doc, list, select });
  const items = builder.items;
  const buildRaw = builder.build;
  const build = () => { buildRaw(); built = true; };
  const enabled = () => items().filter((it) => !it.disabled);
  const selectedItem = () => items().find((it) => it.dataset.ref === select.value && !it.disabled);

  const paintActive = (el) => {
    items().forEach((it) => {
      const on = it === el;
      it.classList.toggle("on", on);
      it.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (el && el.id) trigger.setAttribute("aria-activedescendant", el.id);
    else trigger.removeAttribute("aria-activedescendant");
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  };
  const sync = () => {
    const at = select.options[select.selectedIndex];
    if (label) label.textContent = at ? at.textContent : "暂无模型";
    // 列表是隐藏菜单，首次展开再建；启动时只更新触发条上的模型名。
    built = false;
    if (open) build();
  };
  const close = (restore = true) => {
    if (!open) return;
    open = false;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    if (gpu) gpu.exit(menu, "modelMenuOut", { duration: 240, onDone: () => { if (!open) menu.hidden = true; } });
    else menu.hidden = true;
    if (restore) trigger.focus();
  };
  const show = () => {
    if (open || !select.options.length) return;
    if (!built) build();
    open = true;
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    paintActive(selectedItem() || enabled()[0]);
    if (gpu) {
      gpu.enter(menu, "modelMenu", { duration: 440 });
      // 低配机直接跳过 24 个菜单项的错峰入场；一次提十几层反而会和 HD610/4GB 抢带宽。
      if (gpu.stagger && !(gpu.profile && gpu.profile().low)) gpu.stagger(items(), "chip", { step: 16, duration: 240 });
    }
  };
  const pick = (ref) => {
    if (select.value === ref) { close(); return; }
    select.value = ref;
    built = false;
    select.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
    close();
  };

  wirePickerEvents({
    doc, trigger, menu, list, select,
    isOpen: () => open, close, show, pick, sync, enabled, items, paintActive,
  });
  // 空闲时先建好隐藏列表，第一次点模型条不再现建十来个按钮。
  const prepare = () => { if (!built) build(); };
  return { sync, prepare, close, isOpen: () => open };
}
