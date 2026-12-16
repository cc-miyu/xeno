import { copyButton } from "./visual.js";

// 回答下方的动作条：只保留复制，指向已经落地的正文。
function answerActions(source, toast) {
  return [
    copyButton("复制", source, (ok) => toast(ok ? "已复制" : "没复制上", ok ? "" : "bad")),
  ];
}

// 一轮只收尾一次：事件路径和 request 兜底可能同时到，谁先到谁负责。
export function createTurns(t) {
  function finishTurn(a) {
    const cur = t.getCur();
    if (!cur || cur.turnId !== a.turnId || cur.finished) return false;
    cur.finished = true;
    // 思考正文已经在 thinkBody 里长着了；收尾时只把最后 120ms 的尾巴补进去，
    // 不再重新拼一份同样大小的字符串、再造一个同样大小的 details 正文。
    const liveThink = cur.thinkBody || null;
    if (liveThink && cur.thinkPending) {
      const room = Math.max(0, t.THINK_MAX - liveThink.length);
      if (room) liveThink.appendData(String(cur.thinkPending).slice(0, room));
      cur.thinkPending = "";
    }
    t.cleanArtifacts();
    const shown = cur.stream.text();
    const final = String(a.content || "");
    const empty = String((a.meta && a.meta.emptyWhy) || "") || "（它这次没说话）";
    // 收尾直接落到最终正文：用户已经等完这一轮，不再把最后半截按帧追。
    if (!shown) cur.stream.set(final || empty);
    else if (final && final !== shown) cur.stream.set(final);
    cur.stream.end();
    // 以 stream 最终 target 为准：调度器只给部分正文或空 content 时，
    // 已上屏的 shown 不能被丢掉；空态占位文案不进 history。
    const body = String(cur.stream.text() || "").trim();
    const say = body === empty && !final ? "" : body;
    const ms = Number(a.meta && a.meta.ms) || 0;
    const bits = [
      Number(a.meta && a.meta.ttft) > 0 ? " · 首字 " + (Number(a.meta.ttft) / 1000).toFixed(1) + "s" : "",
      Number(a.meta && a.meta.ttft) >= 1500 && Number(a.meta.headersMs) > 0 ? " · 响应头 " + (Number(a.meta.headersMs) / 1000).toFixed(1) + "s/预填 " + (Number(a.meta.prefillMs) / 1000).toFixed(1) + "s" : "",
      a.meta && a.meta.switches ? " · 备用接 " + a.meta.switches + " 次" : "",
      Number(a.meta && a.meta.cached) > 0
        ? " · 缓存 " + (Number(a.meta.input) > 0
          ? Math.round((Number(a.meta.cached) / Number(a.meta.input)) * 100) + "%"
          : Math.round(Number(a.meta.cached) / 1000) + "k")
        : "",
      Number(a.meta && a.meta.frames) > 0 ? " · " + a.meta.frames + " 段" : "",
      a.mode === "ocr" ? " · OCR 正文" : (a.mode === "meta" ? " · 页面信息" : (a.mode === "text" ? " · 读正文" : (a.mode === "vision" ? " · 看图" : ""))),
    ];
    if (cur.status) cur.status.textContent = (ms > 0 ? "完成 · " + (ms / 1000).toFixed(1) + "s" : "完成") + bits.join("");
    if (say) {
      const acts = document.createElement("div");
      acts.className = "acts";
      acts.append(...answerActions(() => say, t.toast));
      t.innerEl.appendChild(acts);
    }
    t.trimInner();
    t.scrollEnd();
    // 实时块里是各步思考拼起来的全集；a.reasoning 只有最后一步，只在没流到实时块时兜底。
    const think = String((liveThink && liveThink.textContent) || a.reasoning || "").slice(0, t.THINK_MAX);
    const state = t.getState();
    if (think && state && state.cfg && state.cfg.showThink !== false) {
      const det = document.createElement("details");
      det.className = "think-fold";
      const sum = document.createElement("summary");
      const thinkBody = document.createElement("div");
      thinkBody.className = "think-live";
      if (liveThink) {
        const have = liveThink.textContent;
        if (think.startsWith(have)) {
          if (think.length > have.length) liveThink.appendData(think.slice(have.length));
        } else {
          liveThink.textContent = think;
        }
        thinkBody.append(liveThink);
      } else {
        thinkBody.textContent = think;
      }
      sum.innerHTML = "思考<i> · " + thinkBody.textContent.length + " 字</i>";
      det.append(sum, thinkBody);
      cur.bubble.insertBefore(det, cur.bubble.querySelector(".txt"));
    }
    t.rememberTurn(say);
    t.setCur(null);
    t.setBusy(false);
    t.flashDone();
    t.setDot("idle");
    return true;
  }

  function failTurn(a) {
    const cur = t.getCur();
    if (!cur || cur.turnId !== a.turnId || cur.finished) return false;
    // 失败也要把已经上屏的半截正文记进 history；至少下一轮知道用户看过什么。
    const partial = String(cur.stream.text() || "").trim();
    cur.stream.end();
    // 失败回滚：还在跑的 chip 不能永远停在“跑着…”。
    t.innerEl.querySelectorAll(".tool.run").forEach((n) => {
      n.classList.remove("run");
      n.classList.add("bad");
      const tx = n.querySelector(".tx");
      if (tx) { tx.textContent = "没成"; n.dataset.ret = "没成"; }
    });
    t.cleanArtifacts();
    if (cur.status) cur.status.textContent = "这条线没走通";
    if (!a.quiet) t.errBox(a.code, a.message);
    t.rememberTurn(partial);
    t.setCur(null);
    t.setBusy(false);
    t.setDot("bad");
    return true;
  }

  return { finishTurn, failTurn };
}
