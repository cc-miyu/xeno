// 钥匙区由后台 state.providers 生成；加供应商只改 providers 契约，不再手抄 HTML。
export function createKeys({ el, keysBox }) {
  let keySig = "";
  let fields = [];
  const addKeyField = (key, label, placeholder, base) => {
    const field = document.createElement("div");
    field.className = "field";
    const lab = document.createElement("label");
    lab.textContent = label;
    const inp = document.createElement("input");
    inp.dataset.k = key;
    inp.dataset.keyField = "1";
    inp.type = base ? "text" : "password";
    inp.placeholder = placeholder || "";
    // 多号：同一个 provider 的钥匙可以写多个（换行 / 逗号分开），免费池按号限次，
    // 一个号用完自动换下一把（model.catalog.rotateKey）。
    inp.title = "可以写多个号（换行或逗号分开）：一个号的免费额度用完会自动换下一把";
    inp.autocomplete = "off";
    field.append(lab, inp);
    keysBox.appendChild(field);
  };
  const renderKeys = (providers) => {
    const rows = (Array.isArray(providers) ? providers : []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const sig = rows.map((p) => [p.id, p.baseField, p.keyField, p.baseLabel, p.keyLabel].join(":")).join("|");
    if (sig === keySig) return;
    keySig = sig;
    keysBox.replaceChildren();
    for (const p of rows) {
      if (p.baseField) addKeyField(p.baseField, p.baseLabel || p.name + " 地址", p.basePlaceholder, true);
      if (p.keyField) addKeyField(p.keyField, p.keyLabel || p.name + " 钥匙", p.keyPlaceholder, false);
    }
    fields = Array.from(el.querySelectorAll(".field"));
  };
  return { renderKeys, fields: () => fields };
}
