import { safeCall } from "../../../core/index.js";
import { isShown, isEditHost } from "./read.js";

// 页面上"哪些元素算可操作候选"，以及怎么把它们找出来（含影子树与 iframe）。
// 这里只做遍历，不认识编号，也不认识定位描述——编号和指纹在 dom-index.js。

// 页面候选是一组固定标签/属性，不是调用方随便传的 CSS。用一次元素遍历
// 判定，比让选择器引擎把整页元素对 11 条选择器逐条匹配便宜一个数量级；
// 只用于 collect 的固定候选集，deepAll 仍保留通用 CSS 查询能力。
const ROLES = new Set(["button", "link", "tab", "menuitem"]);

export function pickable(el) {
  const tag = el.localName;
  if (tag === "button" || tag === "textarea" || tag === "select") return true;
  if (tag === "input") return String(el.type || "").toLowerCase() !== "hidden";
  if (tag === "a") return el.hasAttribute("href");
  if (ROLES.has(el.getAttribute("role"))) return true;
  // 只认编辑主机本身：isContentEditable 对主机内部段落也为 true，豆包真机就出 35/36 两个 editbox。
  if (isEditHost(el)) return true;
  return el.hasAttribute("onclick");
}

export function createWalk({ d }) {
  // 边扫边判：一次遍历同时完成"找候选"和"过滤可见"。
  // 原来分两层池——原始池上限 max(240, cap*4)，再过滤到 cap。隐藏元素多时原始池先满，
  // 后面的可见元素根本扫不到；隐藏元素少时又多扫三倍无关节点。倍数怎么猜都是错的。
  // 现在只有 cap 一个上限，扫够可见的就停。
  function walkPicks(root, out, max, seen) {
    const doc = root.ownerDocument || (root.nodeType === 9 ? root : d);
    if (!doc || typeof doc.createTreeWalker !== "function") return;
    const walker = doc.createTreeWalker(root, 1, null);
    let el = walker.nextNode();
    while (el && out.length < max) {
      if (pickable(el) && isShown(el, true, seen)) out.push(el);
      el = walker.nextNode();
    }
  }

  // 只有主文档候选不足时才会走到这里：影子树/iframe 在旧实现里排在
  // 主文档候选之后，保持同一顺序，避免编号在跨边界时跳动。
  function walkNested(root, out, max, seen) {
    const doc = root.ownerDocument || (root.nodeType === 9 ? root : d);
    if (!doc || typeof doc.createTreeWalker !== "function") return;
    const walker = doc.createTreeWalker(root, 1, null);
    let el = walker.nextNode();
    while (el && out.length < max) {
      if (el.shadowRoot) {
        walkPicks(el.shadowRoot, out, max, seen);
        if (out.length < max) walkNested(el.shadowRoot, out, max, seen);
      }
      if (el.localName === "iframe") {
        safeCall(() => { if (el.contentDocument && out.length < max) {
          walkPicks(el.contentDocument, out, max, seen);
          if (out.length < max) walkNested(el.contentDocument, out, max, seen);
        } });
      }
      el = walker.nextNode();
    }
  }

  function deepAll(root, sel, out, limit) {
    if (!root || out.length >= limit) return out;
    let list;
    try { list = root.querySelectorAll(sel); } catch (e) { return out; }
    for (let i = 0; i < list.length && out.length < limit; i += 1) out.push(list[i]);
    if (out.length >= limit) return out;
    // TreeWalker 只走一遍，不物化整页 NodeList；普通 DOM 装满就直接返回。
    const doc = root.ownerDocument || (root.nodeType === 9 ? root : d);
    if (!doc || typeof doc.createTreeWalker !== "function") return out;
    const walker = doc.createTreeWalker(root, 1, null);
    let el = walker.nextNode();
    while (el && out.length < limit) {
      if (el.shadowRoot) deepAll(el.shadowRoot, sel, out, limit);
      if (el.localName === "iframe") {
        safeCall(() => { if (el.contentDocument) deepAll(el.contentDocument, sel, out, limit); });
      }
      el = walker.nextNode();
    }
    return out;
  }

  function collect(seen, limit) {
    const cap = limit == null ? 160 : Math.max(0, Math.min(160, Math.floor(Number(limit) || 0)));
    const out = [];
    if (cap === 0) return out;
    walkPicks(d, out, cap, seen);
    if (out.length < cap) walkNested(d, out, cap, seen);
    return out;
  }

  return { deepAll, collect };
}
