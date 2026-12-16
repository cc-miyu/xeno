// 侧栏动作目录：palette 只负责呈现，具体动作都在这里定义。
export function createActionDeck({ inputEl, pickEl, onPrefill, onVision, onSettings, onJump, isBusy, onStop }) {
  const page = [
    { id: "read-compact", group: "页面", label: "轻读当前页", hint: "read --compact", run: () => onPrefill("read --compact") },
    { id: "read-body", group: "页面", label: "读页面正文", hint: "read --max-chars 2000", run: () => onPrefill("read --max-chars 2000") },
    { id: "tab-list", group: "页面", label: "列出标签页", hint: "tab list", run: () => onPrefill("tab list") },
    { id: "vision", group: "页面", label: "识屏分析", hint: "截图当前页", run: onVision },
  ];
  const appItems = () => {
    const out = [
      { id: "settings", group: "应用", label: "打开设置", hint: "模型 · 钥匙 · 连接", run: onSettings },
      { id: "bottom", group: "应用", label: "滚到最新", hint: "回到消息末尾", run: onJump },
    ];
    // 停止项必须每次打开面板时按当前状态算；以前只在创建 deck 时算一次，
    // 首屏不忙就永远看不到“停止当前回答”，忙时又永远挂着。
    if (typeof isBusy === "function" && isBusy()) {
      out.unshift({ id: "stop", group: "应用", label: "停止当前回答", hint: "停止生成", run: onStop });
    }
    return out;
  };
  return {
    items() {
      const models = Array.from((pickEl && pickEl.options) || []).filter((o) => o.value).slice(0, 40).map((o) => ({
        id: "model:" + o.value,
        group: "模型",
        label: "切到 " + String(o.textContent || o.value).split("\n")[0],
        hint: "当前回答用这个模型",
        run: () => {
          pickEl.value = o.value;
          pickEl.dispatchEvent(new Event("change", { bubbles: true }));
        },
      }));
      return page.concat(appItems(), models);
    },
  };
}
