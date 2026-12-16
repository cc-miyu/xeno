export function createPaletteBuild({ doc, list, idOf, state, getItems, onRun, setActiveEl }) {
  // 只在第一次打开时建节点；动作集合不变时，后续打开只切 hidden。
  return function build() {
    const items = getItems();
    const key = items.map((it) => [it.id || "", it.label || "", it.group || "", it.hint || ""].join("\u001f")).join("\u001e");
    if (key === state.builtKey && state.nodes.length === items.length) return;
    state.builtKey = key;
    list.replaceChildren();
    state.nodes = [];
    state.heads = [];
    setActiveEl(null);
    let group = "";
    items.forEach((item, i) => {
      if (item.group && item.group !== group) {
        group = item.group;
        const head = doc.createElement("div");
        head.className = "palette-group";
        head.textContent = group;
        head.hidden = true;
        list.appendChild(head);
        state.heads.push({ name: group, el: head });
      }
      const n = doc.createElement("button");
      n.type = "button";
      n.id = idOf(i);
      n.className = "palette-item";
      n.setAttribute("role", "option");
      n.setAttribute("aria-selected", "false");
      n.tabIndex = -1;
      n.hidden = true;
      const label = doc.createElement("b");
      label.textContent = item.label;
      const hint = doc.createElement("span");
      hint.textContent = item.hint || "";
      n.append(label, hint);
      // 闭包只拿索引：同一 key 下 items 被新数组替换时，点击仍然执行当前动作。
      n.addEventListener("click", () => onRun(getItems()[i]));
      state.nodes.push(n);
      list.appendChild(n);
    });
  };
}
