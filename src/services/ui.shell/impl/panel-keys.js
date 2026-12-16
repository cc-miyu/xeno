// 全局快捷键只在这里收口。面板不直接判断 palette/settings 的内部状态，
// 只提供三个只读查询和一个停止回调，避免一次 Esc 同时做两件事。
export function wireHotkeys(doc, opts) {
  doc.addEventListener("keydown", (e) => {
    // 输入法组合中（拼音还没上屏）的按键属于候选词操作，不是快捷键：
    // 否则 Esc 取消候选会把正在跑的回答掐掉。
    if (e.isComposing || e.keyCode === 229) return;
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "k") {
      if (opts.paletteOpen()) return;
      if (opts.settingsOpen()) opts.closeSettings();
      e.preventDefault();
      opts.openPalette();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === "l") {
      if (opts.paletteOpen()) return;
      if (opts.settingsOpen()) return;
      e.preventDefault();
      opts.focusInput();
      return;
    }
    if (e.key === "Escape" && opts.paletteOpen()) return;
    if (e.key === "Escape" && opts.settingsOpen()) {
      opts.closeSettings();
      return;
    }
    if (e.key === "Escape" && opts.isBusy() && !e.defaultPrevented) {
      e.preventDefault();
      opts.stop();
    }
  });
}
