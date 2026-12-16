import { fail } from "../../../core/index.js";
import { makeCandidates, makeBodyText, isShown, labelOf } from "./read.js";
import { createIndex } from "./dom-index.js";
import { createTarget } from "./dom-target.js";
import { createEventTools } from "./dom-event.js";

// 页面 DOM 只做装配：索引、定位、事件派发各自成文件，共享同一份编号状态。
export function createDom({ w, d, trusted }) {
  const index = createIndex({ w, d });
  const LABEL = labelOf;
  const viewOf = (el) => (el && el.ownerDocument && el.ownerDocument.defaultView) || w;
  const bodyText = makeBodyText(d);
  const pageInfo = () => ({ url: w.location.href, title: d.title, w: Math.round(w.innerWidth), h: Math.round(w.innerHeight) });
  let candidates = null;

  function find(args) {
    const idx = Number(args.idx);
    const el = index.BY_ID.get(idx);
    if (el && index.BY_EL.get(el) !== idx) {
      throw fail("E_PAGE_GONE", { message: "编号 " + idx + " 的元素已经变了。" + candidates() + "。重新 read --compact 后再点" });
    }
    // 元素被重渲染换掉时先按指纹认人：引用断了不等于东西没了。
    // 只有"整页唯一"才认回；指纹撞车就明确说换了，不去猜第几个——
    // 猜错了就是点错按钮，而这正是要消灭的那类错。
    if (el && !el.isConnected) {
      const want = index.FP.get(idx);
      const seen = new WeakMap();
      const same = want ? index.collect(seen).filter((x) => index.fpOf(x, seen) === want) : [];
      if (same.length === 1) {
        index.BY_ID.set(idx, same[0]); index.BY_EL.set(same[0], idx);
        return same[0];
      }
      index.BY_ID.delete(idx); index.FP.delete(idx);
      throw fail("E_PAGE_GONE", {
        message: "编号 " + idx + " 的元素被页面换掉了，"
          + (same.length > 1 ? "页面上有 " + same.length + " 个长得一样的，不替你猜。重新 read --compact 后再点" : "也没找到长得一样的。重新 read --compact 后再点"),
      });
    }
    if (el && !isShown(el)) {
      index.BY_ID.delete(idx); index.BY_EL.delete(el);
      throw fail("E_PAGE_GONE", { message: "编号 " + idx + " 的元素已经隐藏或删除了。" + candidates() + "。重新 read --compact 后再点" });
    }
    if (!el) throw fail("E_PAGE_GONE", { message: "编号 " + idx + " 不在这次的回执里。" + candidates() + "。改用 click/type --by_text=描述 直接定位，或重新 read --compact" });
    return el;
  }

  candidates = makeCandidates(index.renumber);
  const targetOf = createTarget({ d, deepAll: index.deepAll, collect: index.collect, find, candidates, LABEL });
  const { fire, setValue, pickOption } = createEventTools({ w, viewOf });
  return {
    d, w, BY_ID: index.BY_ID, BY_EL: index.BY_EL, deepAll: index.deepAll, collect: index.collect,
    renumber: index.renumber, index, bodyText, pageInfo, candidates, find, targetOf, fire, setValue, pickOption, viewOf, LABEL,
    trusted: trusted || null,
  };
}
