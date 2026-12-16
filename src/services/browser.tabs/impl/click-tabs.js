// 点击类动作的标签页观察：target="_blank" 或 window.open 会在当前页之外
// 新开标签页，页面侧的 DOM/URL 观察窗只能看到“当前页没变化”。以前回执
// 只说“点了”，模型就会在旧搜索页上反复点同一批结果，永远等不到跳转回执。
// 这里在动作前后各查一次标签页列表：新开了标签页就如实写进回执，并把单个
// 新页切到前台，让下一次 read 直接读新页；多个新页不替模型猜，列出 id 让它选。

import { nowMs } from "../../../core/index.js";

const POLL_MS = 50;
const WAIT_MS = 250;
const LOAD_MS = 1200;
const textOf = (out) => (typeof out === "string" ? out : String(out && out.text != null ? out.text : ""));
const urlOf = (t) => String((t && (t.url || t.pendingUrl)) || "");
const tabLine = (t) => "[" + t.id + "] " + (urlOf(t) || "（地址还没出来）");

// 哪些动作可能新开标签页：click/dblclick、press，以及带 submit 的 type；
// browser_act 把同一批动作包在 action 字段里，判据复用同一张表。
export function clickMayOpenTab(op, args) {
  const a = args || {};
  if (op === "click" || op === "dblclick" || op === "press") return true;
  if (op === "type") return !!a.submit;
  if (op !== "act") return false;
  const act = String(a.action || "");
  if (act === "click" || act === "click_at" || act === "dblclick" || act === "press") return true;
  return act === "type" && !!a.submit;
}

export function newTabs(before, after) {
  const seen = new Set((before || []).map((t) => t && t.id).filter((id) => id != null));
  return (after || []).filter((t) => t && t.id != null && !seen.has(t.id));
}

async function listTabs(b) {
  if (!b || !b.tabs || typeof b.tabs.query !== "function") return null;
  try {
    const rows = await b.tabs.query({});
    return Array.isArray(rows) ? rows : null;
  } catch (e) {
    return null;
  }
}

async function waitForNewTabs(b, before, firstAfter, clock) {
  let after = firstAfter || before;
  let fresh = newTabs(before, after);
  const until = nowMs() + WAIT_MS;
  while (!fresh.length && nowMs() < until) {
    await clock.sleep(POLL_MS);
    after = await listTabs(b);
    if (!after) break;
    fresh = newTabs(before, after);
  }
  return { fresh, after };
}

async function waitLoaded(b, id, clock) {
  if (!b || !b.tabs || typeof b.tabs.get !== "function") return;
  const until = nowMs() + LOAD_MS;
  while (nowMs() < until) {
    let t = null;
    try { t = await b.tabs.get(id); } catch (e) { return; }
    if (!t || t.status !== "loading") return;
    await clock.sleep(POLL_MS);
  }
}

async function activateTab(b, id) {
  if (!b || !b.tabs || typeof b.tabs.update !== "function") return false;
  try {
    await b.tabs.update(id, { active: true });
    return true;
  } catch (e) {
    return false;
  }
}

function withNote(out, note, meta) {
  let next = null;
  if (out && typeof out === "object") {
    next = Object.assign({}, out, { text: textOf(out) + note });
  } else {
    next = { text: String(out == null ? "" : out) + note };
  }
  next.meta = Object.assign({}, (out && typeof out === "object" && out.meta) || {}, meta);
  return next;
}

async function annotate(b, out, fresh, clock) {
  const rows = fresh.map((t) => ({
    id: t.id,
    url: urlOf(t),
    title: String(t.title || ""),
    active: !!t.active,
  }));
  if (fresh.length === 1) {
    const t = fresh[0];
    const wasActive = !!t.active;
    const moved = wasActive ? true : await activateTab(b, t.id);
    if (moved) await waitLoaded(b, t.id, clock);
    const where = moved
      ? (wasActive ? "（已是当前页）" : "（已切到这一页）")
      : "（没切过去；先 browser_tab switch " + t.id + "）";
    const note = "\n【新标签页】点击新开了标签页 " + tabLine(t)
      + (moved ? where + "；下一步 read 读新页，不要还在旧页重复点" : where + " 再 read");
    return withNote(out, note, { tabId: t.id, newTabs: rows });
  }
  const note = "\n【新标签页】点击新开了 " + fresh.length + " 个标签页："
    + fresh.map(tabLine).join("；")
    + "。还没自动切页；先 browser_tab switch <id> 再 read";
  return withNote(out, note, { newTabs: rows });
}

// 包装 browser.tabs.ask：只在可能开新页的动作前后观察标签列表，
// 其余 read/query/storage 等原样直通，不增加开销。
export function createAskWithTabs(b, ask, clock) {
  const waitClock = clock || { sleep: () => Promise.resolve() };
  return async function askAndWatch(op, args, opt) {
    if (!clickMayOpenTab(op, args)) return ask(op, args, opt);
    const before = await listTabs(b);
    if (!before) return ask(op, args, opt);
    const out = await ask(op, args, opt);
    const after = await listTabs(b);
    if (!after) return out;
    let fresh = newTabs(before, after);
    // 页面已给出同页 URL 变化（SPA/整页跳转）时不再等；
    // 其余情况给浏览器一小段时间把异步新标签页登记出来。
    if (!fresh.length && !/URL → /.test(textOf(out))) {
      fresh = (await waitForNewTabs(b, before, after, waitClock)).fresh;
    }
    if (!fresh.length) return out;
    return annotate(b, out, fresh, waitClock);
  };
}