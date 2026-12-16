import { JSDOM } from "jsdom";
import { createPanelEvents } from "../src/services/ui.shell/impl/panel-events.js";
import { createTurns } from "../src/services/ui.shell/impl/turns.js";
import { PROTOCOL_NOTE, systemPrompt } from "../src/lib/prompt.js";
import { submitSaid } from "../src/services/browser.page/impl/actions-common.js";
import { createType } from "../src/services/browser.page/impl/actions-write.js";

// 思考块不再把“执行中/等下一步”盖成“思考中”；多步思考分段保留，收尾不丢前几步。
let bad = 0;
const ok = (name, cond, extra) => { if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); } else console.log("✓ " + name); };

const dom = new JSDOM('<!doctype html><html><body><div id="bubble"><div class="txt"></div></div><div id="inner"></div></body></html>');
globalThis.document = dom.window.document;
const bubble = document.getElementById("bubble");
const inner = document.getElementById("inner");

let text = "";
const stream = {
  text: () => text,
  push: (t) => { text += t; },
  reset: (t) => { text = String(t || ""); },
  set: (t) => { text = String(t || ""); },
  end: () => {},
};
const cur = {
  turnId: "t1", bubble, stream, chips: new Map(), toolKeys: new Map(),
  finished: false, status: { textContent: "" },
};
let alive = cur;
const p = {
  getCur: () => alive,
  clearPlaceholder() {},
  scrollEnd() {},
  getState: () => ({ cfg: { showThink: true } }),
  THINK_MAX: 2000,
  toolChip: () => {
    const chip = document.createElement("div");
    chip.innerHTML = '<span class="tx"></span>';
    bubble.append(chip);
    return chip;
  },
  toast() {},
  finishTurn() {},
  failTurn() {},
};
const ev = createPanelEvents(p);
const head = () => (bubble.querySelector(".think-head") || {}).textContent || "";
const body = () => String((bubble.querySelector(".think-live") || {}).textContent || "");
const chipTx = () => String((bubble.querySelector(".tx") || {}).textContent || "");

ev.think({ turnId: "t1", t: "第一步先找输入框" });
ok("开头标题是思考中", head() === "思考中 · 正在拆解这一步", head());
ev.tool({ turnId: "t1", phase: "start", id: "a", name: "browser_type", args: {} });
ok("工具开跑后标题改执行中", head() === "动作执行中 · 等回执", head());
ev.tool({ turnId: "t1", phase: "end", id: "a", name: "browser_type", ok: true, text: "好了" });
ok("回执到了标题改等下一步", head() === "已回执 · 等下一步", head());
ok("工具 chip 正常落好了", chipTx() === "好了", chipTx());
ev.think({ turnId: "t1", t: "第二步再读一下" });
ok("下一步思考标题回到思考中", head() === "思考中 · 正在拆解下一步", head());
await new Promise((r) => setTimeout(r, 150));
ok("两步思考分段保存", body() === "第一步先找输入框\n\n第二步再读一下", JSON.stringify(body()));
ev.tool({ turnId: "t1", phase: "start", id: "b", name: "browser_read", args: {} });
ev.tool({ turnId: "t1", phase: "end", id: "b", name: "browser_read", ok: false, text: "没成" });
ok("失败回执标题说明没成功", head() === "没成功 · 等下一步", head());

const turns = createTurns({
  getCur: () => alive,
  setCur: (v) => { alive = v; },
  THINK_MAX: 2000,
  cleanArtifacts: () => { bubble.querySelectorAll(".thinking").forEach((n) => n.remove()); },
  innerEl: inner,
  trimInner() {},
  scrollEnd() {},
  toast() {},
  rememberTurn() {},
  setBusy() {},
  flashDone() {},
  setDot() {},
  getState: () => ({ cfg: { showThink: true } }),
  errBox() {},
});
const done = turns.finishTurn({
  turnId: "t1", content: "明白，已完成", reasoning: "最后一步自己的思考", mode: "text",
  meta: { ms: 1200 },
});
ok("收尾成功", done === true, String(done));
const fold = bubble.querySelector("details.think-fold");
ok("收尾折出思考块", !!fold);
ok("收尾保留全部步骤的思考而不是只剩最后一步", !!fold && fold.textContent.includes("第一步先找输入框") && fold.textContent.includes("第二步再读一下"), fold && fold.textContent);

// reset 清空并回到开头标题
const cur2 = { turnId: "t2", bubble: document.createElement("div"), stream, chips: new Map(), toolKeys: new Map(), finished: false, status: { textContent: "" } };
cur2.bubble.innerHTML = '<div class="txt"></div>';
bubble.append(cur2.bubble);
alive = cur2;
ev.think({ turnId: "t2", t: "旧候选" });
ev.reset({ turnId: "t2", text: "" });
ok("reset 清空思考正文", !cur2.thinkBody || cur2.thinkBody.textContent === "");
ok("reset 标题回到思考中", cur2.thinkHead.textContent === "思考中 · 正在拆解这一步", cur2.thinkHead.textContent);

// 提示词与回执：只让输入/提交时不要再多读一遍
ok("协议提示词禁止回执后再 read 复读", /别再用 read 复读确认/.test(PROTOCOL_NOTE));
const sys = systemPrompt({}, true, true, { BASE_SET: ["browser_type"], catalogDoc: () => "工具表" }, false);
ok("完整系统提示词带同样约束", /别再 read 一遍确认/.test(sys));
const input = document.createElement("input");
input.value = "明白，已完成";
ok("框里留字的提交回执不再催着 read", /要看结果再 read/.test(submitSaid(input, false, "明白，已完成")) && !/下一步 read/.test(submitSaid(input, false, "明白，已完成")), submitSaid(input, false, "明白，已完成"));
input.value = "";
const cleared = submitSaid(input, false, "明白，已完成");
ok("框清空的提交回执直接确认已发出", /发出去了，框已清空/.test(cleared) && !/read/.test(cleared), cleared);

input.value = "";
const box = document.createElement("input");
box.scrollIntoView = () => {};
const fakeDom = {
  d: document, w: dom.window, BY_EL: new Map(), trusted: null,
  collect: () => [box],
  targetOf: () => box,
  setValue: (el, v) => { el.value = v; },
  pickOption: () => "",
};
const typeOnly = createType(fakeDom, async (_label, fn) => { await fn(); return "好了"; });
const typed = await typeOnly({ text: "明白，已完成" });
ok("只填字未提交的回执不催着按回车", /用户明确要发送时再 press Enter/.test(typed) && !/下一步 press Enter/.test(typed), typed);
ok("未提交回执不再出现下一步指令口吻", !/下一步 press Enter 就发出去/.test(typed));
const srcPrompt = systemPrompt({}, true, true, { BASE_SET: ["browser_type"], catalogDoc: () => "工具表" }, false);
ok("提示词禁止只让输入时擅自提交", /不要擅自 press Enter 或点发送/.test(PROTOCOL_NOTE) && /不要擅自 press Enter 或点发送/.test(srcPrompt));

if (bad) { console.log("\n" + bad + " 项没过"); process.exit(1); }
console.log("\n全过");