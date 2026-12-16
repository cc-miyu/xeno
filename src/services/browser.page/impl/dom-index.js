import { isActionable, labelOf, isEditHost } from "./read.js";
import { createWalk } from "./dom-walk.js";

// 页面 DOM 索引：编号、指纹、以及编号列表。
// 遍历在 dom-walk.js，定位在 dom-target.js，这里只持有"这一页现在有哪些编号"。
const quoted = (s) => (s.indexOf('"') < 0 && s.indexOf("\\") < 0 ? '"' + s + '"' : JSON.stringify(s));

export function createIndex({ w, d }) {
  const BY_ID = new Map();
  // BY_EL 只做反向查号，值是弱引用：元素被页面扔掉就随 GC 走，不需要也不该清空。
  const BY_EL = new WeakMap();
  // 编号不只是一个 WeakMap 键：它同时绑一份“指纹”（控件类型 + 可访问名）。
  // 页面轻微重渲染（列表刷新、组件重挂载）会把节点换掉，引用断了但东西还在原地；
  // 指纹在整页唯一就认回来，不唯一就明确说“元素换了”——宁可不认，也不认错。
  const FP = new Map();
  let nextId = 1;
  // 上一次 renumber 时的地址。SPA 换词/换路由不会销毁文档，旧编号和旧指纹
  // 会一直指着上一页的元素；这里发现地址变了就整表作废。
  let href = "";
  const LABEL = labelOf;
  const { deepAll, collect } = createWalk({ d });

  // 指纹：编号记下的"这是什么东西"。控件类型 + 可访问名，
  // renumber 记录它、find 认回它，两处必须是同一个算法，所以只写在这一次。
  // name 可由调用方传进来复用（renumber 本来就为列表算过一次）。
  function fpOf(el, seen, name) {
    const tag = el.localName || (el.tagName ? el.tagName.toLowerCase() : "");
    const kind = tag === "input" ? "input:" + (el.type || "text") : (isEditHost(el) ? "editbox" : tag);
    return kind + "|" + (name === undefined ? LABEL(el, seen) : name);
  }

  // 只清正向表；nextId 不回退——编号一旦复用，模型手里的旧编号就会指向
  // 新页上的另一个元素，那是错点，比“编号失效、重新 read”危险得多。
  function drop() {
    BY_ID.clear();
    FP.clear();
  }

  function renumber(limit) {
    // 只看 origin+path+query：hash 常被前端拿去记滚动位置，跟着它整表作废
    // 会让模型同一页反复 read。真正换页一定会动 path 或 query。
    const loc = w && w.location;
    const now = String((loc && (loc.origin + loc.pathname + loc.search)) || "");
    if (now !== href) { href = now; drop(); }
    // 一次 renumber 内共享可见性缓存，标签阶段不再为每个后代重走父链。
    const seen = new WeakMap();
    const max = limit == null ? Infinity : Math.max(0, Math.floor(Number(limit) || 0));
    const limited = limit != null;
    const els = collect(seen, limited ? max : undefined);
    const keep = limited ? null : new Set(els);
    // 全量读取时，这次 collect 没看到的节点（删除或隐藏）不能继续持有旧编号；
    // 候选只收前 N 个时不能按 keep 清，否则会把后面仍是 connected 的旧编号误删。
    for (const [id, el] of BY_ID) if (!el || !el.isConnected || (keep && !keep.has(el))) {
      BY_ID.delete(id); BY_EL.delete(el); FP.delete(id);
    }
    const lines = [];
    for (let i = 0; i < els.length && i < max; i += 1) {
      const el = els[i];
      let idx = BY_EL.get(el);
      if (!idx || BY_ID.get(idx) !== el) {
        idx = nextId; nextId += 1; BY_EL.set(el, idx); BY_ID.set(idx, el);
      }
      const tag = el.localName || (el.tagName ? el.tagName.toLowerCase() : "");
      // input 原来只写 type（text/checkbox…），和普通元素撞名：模型看到 text 分不清
      // 那是能填种的输入框还是只读 DIV。前缀一次，控件类型和控件能力就都在一行里。
      const kind = tag === "input" ? "input:" + (el.type || "text") : (isEditHost(el) ? "editbox" : tag);
      const name = LABEL(el, seen);
      // 指纹 = 控件类型 + 可访问名。页面重渲染把节点换掉时引用会断，指纹还在。
      // kind 上面已经算过，直接拼，不再走 fpOf 重算一遍 isEditHost。
      FP.set(idx, kind + "|" + name);
      lines.push(idx + ". " + kind + (name ? " " + quoted(name) : "") + (isActionable(el) ? "" : " [disabled]"));
    }
    return lines;
  }

  return { BY_ID, BY_EL, deepAll, collect, renumber, drop, LABEL, FP, fpOf };
}
