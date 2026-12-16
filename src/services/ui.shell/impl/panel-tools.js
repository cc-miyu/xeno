// 工具 chip 的乐观占位与 reconcile。URL 键只活在本轮 cur 里；
// 同 id 重放、结果先到、同轮同 URL 都不长第二张 chip。
export function handleTool(a, cur, toolChip) {
  if (!cur || cur.turnId !== a.turnId) return;
  // chip 是乐观占位：start 先上“跑着…”，end 再 reconcile。
  // 结果比 start 先到、同一 id 重放、同一轮 browser_open 重复同一 URL
  // 都不能再长第二张 chip；URL 键只活在本轮 cur 里。
  const keyOf = (x) => (x && x.args && x.args.url
    ? "open:" + String(x.args.url).replace(/\/+$/, "")
    : "");
  const ensure = () => {
    const id = a.id || ("anon-" + cur.chips.size);
    let chip = cur.chips.get(id);
    if (!chip) {
      const urlKey = keyOf(a);
      const shared = urlKey ? cur.toolKeys.get(urlKey) : null;
      chip = shared && shared.isConnected ? shared : toolChip(a.name, a.args);
      if (urlKey) cur.toolKeys.set(urlKey, chip);
      cur.chips.set(id, chip);
    }
    return chip;
  };
  if (a.phase === "start") {
    if (cur.status) cur.status.textContent = "调用工具…";
    const chip = ensure();
    // 同一个 id 已经收过结果，晚到的 start 不能把“没成/好了”洗回跑着。
    if (chip.dataset.done === "1") return;
    chip.classList.add("run");
    chip.classList.remove("bad");
    const tx = chip.querySelector(".tx");
    tx.textContent = "跑着…";
    chip.dataset.ret = "跑着…";
    return;
  }
  if (cur.status) cur.status.textContent = "等下一步…";
  const last = ensure();
  last.classList.remove("run");
  last.classList.remove("bad");
  const tx = last.querySelector(".tx");
  const reused = !!(a.meta && (a.meta.reused || a.meta.cached));
  tx.textContent = a.ok ? (reused ? "复用" : "好了") : "没成";
  last.dataset.ret = tx.textContent;
  last.dataset.done = "1";
  if (!a.ok) last.classList.add("bad");
}
