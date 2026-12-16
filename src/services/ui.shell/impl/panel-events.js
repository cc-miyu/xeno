import { handleTool } from "./panel-tools.js";

// 思考块标题跟着步骤走，不再用“思考中”盖住执行和等回执的空档。
const THINK_HEAD = "思考中 · 正在拆解这一步";
const THINK_NEXT = "思考中 · 正在拆解下一步";
const THINK_RUN = "动作执行中 · 等回执";
const THINK_WAIT = "已回执 · 等下一步";
const THINK_FAIL = "没成功 · 等下一步";

function flushThink(cur) {
  if (cur && cur.thinkPending && cur.thinkBody) {
    cur.thinkBody.appendData(cur.thinkPending);
    cur.thinkPending = "";
  }
}

function setThinkHead(cur, text) {
  if (cur && cur.thinkHead) cur.thinkHead.textContent = text;
}

// 面板事件只做“当前轮”的增量渲染；done/fail 交给 turns 收口。
export function createPanelEvents(p) {
  return {
    delta(a) {
      const cur = p.getCur();
      if (!cur || cur.turnId !== a.turnId) return;
      p.clearPlaceholder();
      cur.stream.push(a.t);
      const now = Date.now();
      if (!cur.paintAt || now - cur.paintAt >= 140) {
        cur.paintAt = now;
        if (cur.status) cur.status.textContent = "正在写 · " + cur.stream.text().length + " 字";
      }
      p.scrollEnd();
    },
    think(a) {
      const cur = p.getCur();
      if (!cur || cur.turnId !== a.turnId || !a.t) return;
      const state = p.getState();
      if (state && state.cfg && state.cfg.showThink === false) return;
      if (!cur.thinkEl) {
        const n = document.createElement("div");
        n.className = "thinking";
        const head = document.createElement("div");
        head.className = "think-head";
        head.textContent = THINK_HEAD;
        const body = document.createElement("div");
        body.className = "think-live";
        const node = document.createTextNode("");
        body.append(node);
        n.append(head, body);
        // 等待首字的小方块排在思考块下面；正文一到它先走，思考块留到收尾。
        const before = cur.skel || cur.bubble.querySelector(".txt");
        cur.bubble.insertBefore(n, before);
        cur.thinkEl = n;
        cur.thinkHead = head;
        cur.thinkBody = node;
        cur.thinkBox = body;
        cur.thinkClosed = false;
        if (p.gpu) p.gpu.enter(n, "rise", { duration: 160 });
      } else if (cur.thinkClosed) {
        // 回执后模型又开了一步：旧思考留在上面，空一行，标题回到“思考中”。
        flushThink(cur);
        if (cur.thinkBody.length) cur.thinkBody.appendData("\n\n");
        cur.thinkClosed = false;
        cur.thinkPaintAt = 0;
        setThinkHead(cur, THINK_NEXT);
      }
      const add = String(a.t);
      const room = Math.max(0, p.THINK_MAX - (cur.thinkBody ? cur.thinkBody.length : 0) - (cur.thinkPending || "").length);
      if (room) cur.thinkPending = ((cur.thinkPending || "") + add).slice(0, room);
      const now = Date.now();
      if (now - (cur.thinkPaintAt || 0) >= 120) {
        if (cur.thinkPending && cur.thinkBody) {
          cur.thinkBody.appendData(cur.thinkPending);
          cur.thinkPending = "";
        }
        if (cur.thinkBox) cur.thinkBox.scrollTop = cur.thinkBox.scrollHeight;
        cur.thinkPaintAt = now;
      }
    },
    tool(a) {
      const cur = p.getCur();
      // 工具一开跑 = 这一步的命令说完了，正文该另起一行。以前直接往后追加，
      // 四步的命令会粘成 "miyu readmiyu type 32…"，看着像模型发疯。
      if (cur && a.phase === "start" && cur.stream && typeof cur.stream.text === "function") {
        const seen = cur.stream.text();
        if (seen && !/\n$/.test(seen)) cur.stream.push("\n");
      }
      handleTool(a, cur, p.toolChip);
      if (cur && cur.thinkHead) {
        if (a.phase === "start") {
          flushThink(cur);
          cur.thinkClosed = true;
          setThinkHead(cur, THINK_RUN);
        } else if (cur.thinkClosed) {
          flushThink(cur);
          setThinkHead(cur, a.ok ? THINK_WAIT : THINK_FAIL);
        }
      }
    },
    reset(a) {
      const cur = p.getCur();
      if (!cur || cur.turnId !== a.turnId) return;
      p.clearPlaceholder();
      // reset 不是 end：调度器重置正文后还会继续发 delta。
      cur.stream.reset(a.text || "");
      cur.thinkPending = "";
      // reset 是换模型/换候选：旧候选已经吐出的思考也要从 DOM 里清掉，
      // 否则新候选的第一段思考会粘在旧候选的后面。
      if (cur.thinkBody) cur.thinkBody.textContent = "";
      cur.thinkClosed = false;
      cur.thinkPaintAt = 0;
      setThinkHead(cur, THINK_HEAD);
      if (a.model) p.toast("已切到 " + String(a.model).replace(/^[^/]+\//, ""), "");
    },
    switch(a) {
      const cur = p.getCur();
      if (!cur || cur.turnId !== a.turnId) return;
      if (a.reset) return;
      p.toast("主模型断了，换 " + String(a.to || "").replace(/^[^/]+\//, ""), "");
    },
    done: (a) => p.finishTurn(a),
    fail: (a) => p.failTurn(a),
  };
}
