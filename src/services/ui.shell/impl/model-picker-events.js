export function wirePickerEvents({ doc, trigger, menu, list, select, isOpen, close, show, pick, sync, enabled, items, paintActive }) {
  trigger.addEventListener("click", () => { if (isOpen()) close(); else show(); });
  trigger.addEventListener("keydown", (e) => {
    if (isOpen()) return;
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      show();
    }
  });

  list.addEventListener("click", (e) => {
    const it = e.target.closest && e.target.closest(".model-item");
    if (!it || it.disabled) return;
    pick(it.dataset.ref);
  });

  doc.addEventListener("pointerdown", (e) => {
    if (isOpen() && !menu.contains(e.target) && !trigger.contains(e.target)) close(false);
  });
  doc.addEventListener("keydown", (e) => {
    if (!isOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.key === "Tab") { close(false); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const all = enabled();
      if (!all.length) return;
      const at = all.findIndex((it) => it.classList.contains("on"));
      const next = all[(at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length];
      paintActive(next);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const at = items().find((it) => it.classList.contains("on"));
      if (at && !at.disabled) pick(at.dataset.ref);
    }
  });

  select.addEventListener("change", sync);
}
