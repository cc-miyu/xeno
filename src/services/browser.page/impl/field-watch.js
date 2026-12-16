import { isEditable, isSecretField } from "./read.js";

// 输入框取值的观测。
//
// .value 是 property 不是 attribute：setValue 走 property 时 MutationObserver
// 一个字都收不到。以前这件事靠调用方在拿到回执后 replace 掉“没有可见变化”，
// 等于让下游替观测器补漏。观测缺口应该由观测器自己补。
//
// 密码框只报“变没变”，不回读内容：回执会进聊天记录，也会进模型上下文。

const FIELD_SEL = "input,textarea,[contenteditable]";

function read(el) {
  const secret = isSecretField(el);
  const raw = isEditable(el) ? (el.textContent || "") : String(el.value == null ? "" : el.value);
  return { secret, raw };
}

export function makeFieldWatch(d) {
  const fields = () => {
    try { return d.querySelectorAll(FIELD_SEL); } catch (e) { return []; }
  };

  function snapshot() {
    const m = new Map();
    for (const el of fields()) {
      const r = read(el);
      m.set(el, r.secret ? "##" + r.raw.length : r.raw);
    }
    return m;
  }

  function diff(before, rows, cap) {
    for (const el of fields()) {
      if (rows.length >= cap) return rows;
      if (!before.has(el)) continue;
      const r = read(el);
      const now = r.secret ? "##" + r.raw.length : r.raw;
      if (now === before.get(el)) continue;
      const who = el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.name || el.tagName.toLowerCase();
      const shown = r.secret ? (r.raw ? "已修改（不回读）" : "已清空") : (r.raw ? "→ " + String(r.raw).slice(0, 40) : "已清空");
      rows.push("框「" + String(who).slice(0, 24) + "」" + shown);
    }
    return rows;
  }

  return { snapshot, diff };
}