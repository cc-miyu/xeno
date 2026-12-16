import { fail, safeCall } from "../../../core/index.js";
import { isActionable } from "./read.js";
import { dupNote, matchNote } from "./dom-target.js";
import { blocked } from "./actions-common.js";
import { makeTrustTap, trustSaid } from "./trusted.js";
import { createEditActions } from "./actions-edit.js";

// 页面动作族：指针动作在这里，编辑动作在 actions-edit.js，共用件在 actions-common.js。
// 三个文件各管一段，加一类动作不必动另外两段。

function createPointerActions(dom, withDiff) {
  const { d, fire, targetOf, LABEL } = dom;

  // 指针动作族：定位 → 滚到可视 → 派发同一串事件 → 拼回执。差别只在表里那几列，
  // 加新动作加一行；事件串只定义一次（原来 click/click_at、hover/hover_at 各写了一遍）。
  const TAP = ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointerdown", "mousedown", "pointerup", "mouseup"];
  const HOVER = ["pointerover", "pointerenter", "mouseover", "mouseenter", "mousemove"];
  const label = (el) => JSON.stringify(LABEL(el) || el.tagName.toLowerCase());
  const POINTER = {
    // trust 表示这个动作值得走可信层：只有"站点会检查 isTrusted"的那三个。
    click: { reveal: 1, focus: 1, events: TAP, taps: 1, need: 1, trust: 1, btn: 0, count: 1, say: (el) => "点了 " + label(el) },
    dblclick: { reveal: 1, events: [], taps: 2, after: ["dblclick"], need: 1, trust: 1, btn: 0, count: 2, say: (el) => "双击了 " + label(el) },
    rightclick: { after: ["contextmenu"], extra: { button: 2, buttons: 2 }, need: 1, trust: 1, btn: 2, count: 1, say: (el) => "右键了 " + label(el) },
    hover: { events: HOVER, say: (el) => "悬停了 " + label(el) },
    focus: { reveal: 1, focus: 1, say: (el) => "聚焦了 " + label(el) },
    blur: { blur: 1, say: (el) => "失焦了 " + label(el) },
  };
  const POINT = {
    click_at: { events: TAP, after: ["click"], need: 1, say: (el, a) => "点了坐标 " + a.x + "," + a.y + "（" + (el.tagName || "").toLowerCase() + "）" },
    hover_at: { events: HOVER, say: (el, a) => "悬停了坐标 " + a.x + "," + a.y },
  };

  // 落点校验：目标中心实际命中的是别的元素，说明它被盖住了。
  // el.click() 不看坐标，照样"成功"；真鼠标点下去命中的是遮挡物。
  // 于是回执说"点了提交"，页面没反应——这是最难查的一类错。
  // 影子树里 elementFromPoint 返回宿主，宿主命中按通过算。
  const coveredBy = (el) => {
    if (typeof d.elementFromPoint !== "function") return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const hit = d.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || hit === el || el.contains(hit) || hit.contains(el)) return null;
    const root = el.getRootNode ? el.getRootNode() : null;
    return root && root.host === hit ? null : hit;
  };

  const emit = (el, spec, extra) => {
    const box = extra || spec.extra;
    for (const type of spec.events || []) fire(el, type, box);
    // click 也走 fire：el.click() 产生的 click 事件坐标恒为 (0,0)，
    // 页面用 clientX/clientY 判位置时会被判成"点在左上角"，自定义下拉直接不理。
    for (let i = 0; i < (spec.taps || 0); i++) fire(el, "click", box);
    for (const type of spec.after || []) fire(el, type, box);
  };
  // 前置检查与"真的发出去"分开：可信层要走一趟后台（几十毫秒），
  // 但 disabled / 被遮挡 / 要不要滚到可视，这些判断一步都不能省。
  const prep = (spec, el) => {
    if (spec.need && !isActionable(el)) throw blocked(el);
    if (spec.reveal) el.scrollIntoView({ block: "center", behavior: "instant" });
    // 必须滚完再校验：滚动会改变中心点落在谁身上。
    if (spec.need) {
      const over = coveredBy(el);
      if (over) throw fail("E_TOOL_FAIL", {
        message: "点不到「" + label(el) + "」：中心被「" + label(over) + "」盖住了。"
          + "先关掉弹层或滚走它，再用 click --x/--y 点坐标",
      });
    }
    if (spec.focus) safeCall(() => el.focus({ preventScroll: true }));
    if (spec.blur) el.blur();
  };
  const paint = (spec, el) => { prep(spec, el); emit(el, spec); return spec.say(el); };
  const trustTry = makeTrustTap(dom);

  const byArg = (spec) => (args) => paint(spec, targetOf(args));
  const byPoint = (spec) => (args) => {
    const x = Number(args.x);
    const y = Number(args.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw fail("E_TOOL_ARGS", { message: "需要 x / y 坐标" });
    const el = d.elementFromPoint(x, y) || d.body;
    if (spec.need && !isActionable(el)) throw blocked(el);
    emit(el, spec, { clientX: x, clientY: y });
    return spec.say(el, args);
  };

  // click 是唯一要等页面反应的动作，包一层 withDiff；其余直接跑。
  // 等待时长交给 withDiff 自己的默认值，调用方不硬编码：原来这里固定 80ms，
  // 而 diff.js 的默认是 40ms，两处数字对不上，30 次点击白等 2.4 秒。
  const click = async (args) => {
    const el = targetOf(args);
    const nav = !!(el.closest && el.closest("a[href]"));
    // 预期在发起时就交给观测器：链接会跳转，但跳转发生在回执之后。
    // 以前是拿到回执再 replace 掉那句话——下游替观测器改结论，是兜底的典型。
    return withDiff("点了 " + label(el) + dupNote(el) + matchNote(el), async () => {
      prep(POINTER.click, el);
      const mode = await trustTry(POINTER.click, el);
      if (mode !== "trusted") emit(el, POINTER.click);
      return { tail: trustSaid(mode) };
    }, nav ? 0 : null, nav ? "链接已触发，页面会跳转，这一帧可能还没换页" : "");
  };

  // dblclick / rightclick 只差按钮和次数，共用一条"先可信、后合成"的路。
  const tapBy = async (spec, args) => {
    const el = targetOf(args);
    prep(spec, el);
    const mode = await trustTry(spec, el);
    if (mode !== "trusted") emit(el, spec);
    return spec.say(el) + trustSaid(mode);
  };

  return {
    click,
    click_at: byPoint(POINT.click_at),
    hover_at: byPoint(POINT.hover_at),
    dblclick: (args) => tapBy(POINTER.dblclick, args),
    rightclick: (args) => tapBy(POINTER.rightclick, args),
    hover: byArg(POINTER.hover),
    focus: byArg(POINTER.focus),
    blur: byArg(POINTER.blur),
  };
}

export function createActions(dom, withDiff) {
  return Object.assign({}, createPointerActions(dom, withDiff), createEditActions(dom, withDiff));
}
