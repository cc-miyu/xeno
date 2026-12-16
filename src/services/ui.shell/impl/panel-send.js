// 发送一条：先落用户气泡和占位，再等 chat；事件丢了用返回结果兜底收尾。
export function createSend(p) {
  return async function send() {
    const text = p.inputEl.value.trim();
    if (!text || p.isBusy()) return;
    p.dismissWelcome();
    p.prewarm.cancel();
    p.inputEl.value = "";
    p.autosizeInput(p.inputEl);
    p.follow.jump();

    p.bubble("me", text);
    p.innerEl.appendChild(p.sentLine());
    p.trimInner();
    p.setLastUser(text);
    const ai = p.bubble("ai");
    const wait = p.waitLine();
    const txt = document.createElement("div");
    txt.className = "txt";
    ai.append(wait, txt);
    const st = p.createStream(txt);
    const turnId = "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    p.setCur({
      turnId, bubble: ai, stream: st, chips: new Map(), toolKeys: new Map(), skel: wait, paintAt: 0,
      finished: false, status: ai._head, waitTimer: 0,
    });
    // 秒表只在等待首字期间跑；clearPlaceholder 统一 cancelLater，不留下永久计时器。
    const waitSecs = wait.querySelector(".m-wait-secs");
    const waitAt = Date.now();
    const tickWait = () => {
      const cur = p.getCur();
      if (!cur || cur.skel !== wait || !waitSecs) return;
      waitSecs.textContent = ((Date.now() - waitAt) / 1000).toFixed(1) + "s";
      cur.waitTimer = p.later(500, tickWait);
    };
    p.getCur().waitTimer = p.later(500, tickWait);
    p.setBusy(true);
    p.setDot();

    const model = p.pickEl.value || "";
    try {
      const r = await p.client.request("chat", { text, model, turnId, history: p.history.snapshot() }, p.turnWait());
      if (r) {
        // 事件丢了也走同一条收尾：动作条、思考折叠、history、状态行都不能少。
        p.clearPlaceholder();
        p.finishTurn({ turnId, content: r.content, reasoning: r.reasoning, meta: r.meta || {}, mode: r.mode });
      }
    } catch (e) {
      // 等待超时/断线只收了 UI，后台那一轮不一定已经停：它还会继续耗额度、
      // 继续操作当前标签页。用户这时重发，就变成两轮同时点同一页。
      // 停止只有一个所有者（与 requestStop 同一条通道），这里补发一次。
      p.client.request("stop", { turnId }, 3000).catch(() => {});
      p.failTurn({ turnId, code: e.code || "E_INTERNAL", message: e.message || String(e) });
    }
  };
}
