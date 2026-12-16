import { later } from "../../../core/index.js";
import { isEditable, isEditHost, isSecretField, isShown, isActionable } from "./read.js";
import { boxText, boxSaid } from "./actions-common.js";

// 按键动作族。现在只有 press，但 press 本身要判三件事——焦点在不在框上、
// 这个框天生单行还是多行、按完到底发出去没有——塞回装配点会让那一族变胖，
// 这一族也读不出自己的边界。
// 能接收文字的框：文本类 input、textarea、contenteditable 宿主。
// 复选框/按钮/隐藏域不算，禁用与连不上的也不算。
const NON_TEXT_INPUT = new Set(["checkbox", "radio", "submit", "button", "reset", "file", "image", "hidden", "range", "color"]);
function editableBoxes(d) {
  return Array.from(d.querySelectorAll("input, textarea, [contenteditable]")).filter((el) => {
    if (!isShown(el, false) || !isActionable(el)) return false;
    if (el.localName === "input") return !NON_TEXT_INPUT.has(String(el.type || "text").toLowerCase());
    if (el.localName === "textarea") return true;
    return isEditHost(el);
  });
}

export function createPress({ d, w, withDiff }) {
  // 回车在页面里的含义分两种，而且同一个键在不同框里意思不一样：
  // 单行 input 在 form 里 = 提交；多行 textarea / contenteditable = 换行；
  // 站点自己接管过的（聊天框）= 发送。这一层分不出站点绑了什么，
  // 但能分清“这个框本来是单行还是多行”，也就能在按之前把预期说清楚，
  // 而不是按完再让模型猜。要换行就用 shift。
  return async function press(args) {
    const key = String(args.key || "Enter");
    const shift = !!args.shift;
    let at = d.activeElement || d.body;
    let auto = false;
    // read 完直接 press 时焦点常在页面空白，Enter 打不到任何东西；只有一个编辑框就把焦点放上去。
    if (key === "Enter" && !(isEditable(at) || at.tagName === "INPUT" || at.tagName === "TEXTAREA")) {
      const boxes = editableBoxes(d);
      if (boxes.length === 1) { at = boxes[0]; at.focus({ preventScroll: true }); auto = true; }
    }
    const was = boxText(at);
    const from = w.location.href;
    // 单行/多行：只有 textarea 和 contenteditable 天生多行，input 一律单行。
    const multi = isEditable(at) || at.tagName === "TEXTAREA";
    let out = await withDiff(shift ? "换行" : "按了 " + key, () => {
      const el = at;
      const code = { Enter: 13, Tab: 9, Escape: 27, " ": 32 }[key];
      // composed 决定能不能穿过 Shadow 边界；cancelable 决定站点 preventDefault 后有没有反应。
      for (const type of ["keydown", "keyup"]) {
        const ev = new w.KeyboardEvent(type, { key, bubbles: true, cancelable: true, composed: true, shiftKey: shift });
        if (code) for (const k of ["keyCode", "which"]) Object.defineProperty(ev, k, { get: () => code });
        el.dispatchEvent(ev);
      }
      return shift ? "换行" : "按了";
    }, null);
    // 明确要换行就不判发送：这一步的语义是“加一行”，框里该变长。
    if (shift) return out + (multi ? "\n（多行框，这一下是换行，不是发送）" : "\n（单行框，换行按不出来；这页要发送就用 press Enter）");
    if (key !== "Enter") return out;
    if (auto) out += "\n（已先聚焦唯一的框）";
    if (!isEditable(at) && at.tagName !== "INPUT" && at.tagName !== "TEXTAREA") {
      return out + "\n（焦点不在框上，先 type 到框里）";
    }
    if (!was) return out + boxSaid(was, "", "\n（框是空的，没东西可发）", "\n（读不到框里现在有什么，判断不了发不发得出去；先 read 看一眼）");
    // 框空不空不是唯一判据：豆包回车后不清空框，地址却会跳到带会话 id 的新地址。
    await new Promise((r) => later(150, r));
    if (w.location.href !== from) return out + "\n（地址变了，发出去了）";
    const left = boxText(at);
    const hint = multi ? "\n（这个框天生多行：回车在这里通常只是换行。真要提交，用 click 点这个站的发送/提交按钮）" : "";
    if (left === null) return out + "\n（框里现在读不到，不能确认发没发出去；需要确认页面结果再 read）";
    // 敏感框只报“还有字 / 已清空”，回执会进聊天记录和模型上下文，不能回读内容。
    const secret = isSecretField(at);
    const say = (v) => (secret ? "（敏感输入不回读）" : "「" + v.slice(0, 20) + "」");
    return out + (left ? "\n（框里还有" + say(left) + "，多半没发出去）" + hint : "\n（" + say(was) + "发出去了，框已清空）");
  };
}
