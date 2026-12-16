export function createPickerBuild({ doc, list, select }) {
  const items = () => Array.from(list.querySelectorAll(".model-item"));
  const build = () => {
    list.innerHTML = "";
    Array.from(select.options).forEach((opt, i) => {
      const it = doc.createElement("button");
      it.type = "button";
      it.id = "model-opt-" + i;
      it.className = "model-item";
      it.dataset.ref = opt.value;
      it.setAttribute("role", "option");
      it.disabled = opt.disabled;
      it.tabIndex = -1;
      const name = doc.createElement("span");
      name.className = "model-name";
      // 选项由 models.js 建，label/冷却都走结构字段；不再从“ · ”文案反猜状态。
      const main = String(opt.dataset.label || opt.textContent || "");
      const metaText = opt.dataset.bad === "1" ? "冷却" : "";
      name.textContent = main;
      const mark = doc.createElement("span");
      mark.className = "model-mark";
      mark.textContent = opt.value === select.value && !opt.disabled ? "✓" : "";
      it.setAttribute("aria-selected", opt.value === select.value ? "true" : "false");
      it.append(name);
      if (metaText) {
        const meta = doc.createElement("span");
        meta.className = "model-meta";
        meta.textContent = metaText;
        it.append(meta);
      }
      it.append(mark);
      list.appendChild(it);
    });
  };
  return { items, build };
}
