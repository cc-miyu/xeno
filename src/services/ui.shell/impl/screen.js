// 识屏入口：截图 -> 本地校验 -> 视觉模型 -> 把结果接回同一条消息流。
// 这个文件只负责 UI 编排；截图和模型调用都在 background 的 screen.vision 里。
export function createScreen(env) {
  const {
    inputEl, innerEl, trimInner, scrollEnd, bubble, skeleton, createStream, request,
    isBusy, setBusy, setCur, setLastUser, toast, dismissWelcome, waitMs, model,
    finish, fail,
  } = env;

  let live = 0;
  let turn = null;
  const screen = async function screen() {
    if (isBusy()) return;
    const token = ++live;
    const ask = inputEl.value.trim() || "看看这个页面";
    if (typeof dismissWelcome === "function") dismissWelcome();
    inputEl.value = "";
    setLastUser(ask);
    setBusy(true);
    // 截图最慢等 8 秒；先把用户这句话和 AI 骨架一起上屏，别让人对着空栏等。
    bubble("me", ask);
    const ai = bubble("ai");
    const skel = skeleton();
    const txt = document.createElement("div");
    txt.className = "txt";
    ai.append(skel, txt);
    const st = createStream(txt);
    const turnId = "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    turn = {
      turnId, bubble: ai, stream: st, chips: new Map(), toolKeys: new Map(), skel,
      finished: false, status: ai._head,
    };
    setCur(turn);
    if (ai._head) ai._head.textContent = "正在截图…";
    scrollEnd();

    let shot = null;
    try {
      shot = await request("capture", {}, 8000);
    } catch (e) {
      // 截图权限/内部页失败不把整条路掐死：后台还能读页面正文，用当前模型出报告。
      if (token !== live) return;
      toast("截图没成，改用页面正文", "bad");
    }
    // 用户在截图阶段按了停止：stop 已经收掉这一轮，直接退出。
    if (token !== live) return;

    if (shot) {
      const card = document.createElement("div");
      card.className = "shot";
      const img = document.createElement("img");
      img.src = shot.image;
      img.alt = "当前页面截图";
      img.title = "点一下看全图 · " + (shot.title || "当前页面截图");
      img.addEventListener("click", () => img.classList.toggle("full"));
      const cap = document.createElement("span");
      cap.textContent = "识屏 · " + (shot.title || "当前页面");
      card.append(img, cap);
      innerEl.insertBefore(card, ai);
      trimInner();
    }
    if (ai._head) ai._head.textContent = "识屏中…";
    scrollEnd();

    try {
      const got = await request("vision", {
        turnId,
        model: model(),
        prompt: ask,
        shotId: shot ? shot.shotId : "",
        tabId: shot ? shot.tabId : 0,
        noCapture: !shot,
        title: shot ? shot.title : "",
        url: shot ? shot.url : "",
      }, waitMs());
      // 后台成功时会先发 done；事件万一没到，走和聊天完全相同的收尾：
      // 已上屏的半截正文保留、动作条/history/思考折叠/状态行都补齐。
      finish({
        turnId,
        content: got && got.content,
        reasoning: got && got.reasoning,
        meta: (got && got.meta) || {},
        mode: (got && got.mode) || "vision",
      });
    } catch (e) {
      fail({
        turnId,
        code: (e && e.code) || "E_TOOL_FAIL",
        message: (e && e.message) || String(e),
        quiet: !!(e && e.code === "E_CANCEL"),
      });
    }
    turn = null;
  };
  screen.stop = () => {
    live += 1;
    const at = turn;
    turn = null;
    if (at) fail({ turnId: at.turnId, code: "E_CANCEL", message: "已停止", quiet: true });
  };
  return screen;
}
