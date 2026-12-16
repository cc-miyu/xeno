export function createSave({ q, api, ctx, fills, collect }) {
  const save = q("[data-save]");
  const saved = q("[data-saved]");
  save.addEventListener("click", async () => {
    save.disabled = true;
    const old = save.textContent;
    save.textContent = "保存中…";
    saved.style.color = "";
    try {
      const cfg = collect();
      await api.request("save", { patch: cfg }, 8000);
      saved.classList.add("on");
      saved.textContent = "已保存";
      if (ctx.onSaved) ctx.onSaved(cfg);

      if (cfg.ocKey) {
        try {
          const r = await api.request("ocModels", {}, 8000);
          if (r && r.ok) {
            saved.textContent = "已保存 · 本机同步到 " + r.n + " 个模型"
              + (r.dropped && r.dropped.length ? "（清掉 " + r.dropped.length + " 条失效勾选）" : "");
            const st = await api.request("state", {}, 3000);
            if (st) fills(st);
            saved.classList.add("on");
          } else {
            saved.textContent = "已保存 · 本机模型没拉到：" + String((r && r.why) || "原因不明");
            saved.classList.add("on");
          }
        } catch (e) {
          saved.textContent = "已保存 · 本机模型没拉到：" + String((e && e.message) || e);
          saved.classList.add("on");
        }
      }
    } catch (e) {
      saved.classList.add("on");
      saved.style.color = "var(--err)";
      saved.textContent = "没存上：" + String((e && e.message) || e);
    } finally {
      save.disabled = false;
      save.textContent = old;
    }
  });
}
