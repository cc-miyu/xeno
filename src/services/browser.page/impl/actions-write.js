import { fail, safeCall } from "../../../core/index.js";
import { submitHandle, submitSaid, isBox, boxText, editTarget, soleBox, boxNear } from "./actions-common.js";
import { isSecretField } from "./read.js";

// 写字族：往框里放一段文字，然后证明它真的进去了。
//
// 单独一族不是拆着好看：这一族要判三件别处不判的事——
//   · 目标是框吗（名字对了但落在按钮上是常有的事）
//   · 名字对不上任何元素时该不该硬填（全页只有一个框，目标本身没歧义）
//   · 字进没进去（可信输入走一趟后台，进不去要退回合成赋值并说出来）
export function createType(dom, withDiff) {
  const { d, w, targetOf, setValue, pickOption } = dom;

  // 名字对不上任何元素时怎么落。豆包这类编辑框是纯 CSS 占位，没有 placeholder/aria/label，
  // 用 --by_text "发消息" 找名字必然落空，可全页只有一个能写字的地方——目标本身没有歧义，
  // 缺的只是名字，判失败是把没歧义的活推回给模型。多框时照样拒绝，那时是真分不清。
  // idx/selector 是明确指认，指错了就是错了，不许改道到别的框。
  function pickBox(args) {
    const asked = args.idx || args.by_text || args.selector || args.role;
    if (!asked) return { el: soleBox(dom), why: "" };
    let el = null;
    let err = null;
    try { el = targetOf(args); } catch (e) { err = e; }
    if (el && isBox(el)) return { el, why: "" };
    if (args.by_text) {
      const near = boxNear(dom, String(args.by_text));
      if (near) return { el: near, why: "" };
    }
    if (!err) return { el, why: "" };
    const said = String(args.by_text == null ? args.selector : args.by_text).slice(0, 20);
    return { el: soleBox(dom), why: "（没找到叫「" + said + "」的元素；全页只有一个能写字的地方，就填了它）" };
  }

  return async function type(args) {
    // 文字只有一个来源：text；act select 只带 value 时也走这条。
    const text = args.text == null ? (args.value == null ? "" : args.value) : args.text;
    if (args.text == null && args.value == null) throw fail("E_TOOL_ARGS", { message: "type 缺 text" });
    // 有目标走 targetOf（idx/selector/role/by_text/nth）；没目标就填页面上唯一的框。
    const pick = pickBox(args);
    const el = editTarget(pick.el);
    // 敏感框的值不回读：回执会进聊天记录、也会进模型上下文，写「填了 888888」等于把密码抄了两遍。
    // 判据统一走 read.js 的 isSecretField（password / hidden / 名字或 autocomplete 命中敏感词）。
    const secret = isSecretField(el);
    // 框里的值由 diff 收尾时统一比对（.value 是 property，MutationObserver 收不到）。
    let trustedTyped = false;
    const out = await withDiff("填了 " + (secret ? "••••••" : String(text).slice(0, 40)), () => {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      el.focus({ preventScroll: true });
      if (el.tagName === "SELECT") return "选中了 " + pickOption(el, String(text));
      // 先清空再填：清空用原生 setter（快、稳），写字优先走可信通道。
      // 站点如果靠 beforeinput/keydown 拦合成输入（富文本编辑器都这么干），
      // 只有可信按键能把字放进去；放不进去才退回 setValue，并在回执里说清楚。
      setValue(el, "");
      if (dom.trusted && String(text)) {
        trustedTyped = true;
        el.focus({ preventScroll: true });
      } else {
        setValue(el, String(text));
      }
      if (args.submit) {
        const form = el.closest("form");
        if (form && typeof form.requestSubmit === "function") safeCall(() => form.requestSubmit());
        else { const ev = new w.KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }); Object.defineProperty(ev, "keyCode", { get: () => 13 }); el.dispatchEvent(ev); }  // 没有 form 就派发回车
      }
      return "填了";
    }, args.submit ? 0 : null);
    // 可信输入要等（走后台一趟），所以放在观测窗口之后：窗口只量"页面有没有反应"，
    // 不该被一条消息往返撑长。填完再验一次框里到底有没有字，没有就退回合成赋值。
    if (trustedTyped) {
      const r = await dom.trusted.text(String(text));
      if (!r.ok || boxText(el) !== String(text)) {
        setValue(el, String(text));
        pick.why += "\n（可信输入没进去（" + (r.why || "框里没出现这段字") + "），退回合成赋值：站点如果校验 isTrusted，可能不认）";
      }
    }
    const said = submitSaid(el, secret, text);
    // 框里的值现在由 diff 自己观测（.value 是 property，MutationObserver 收不到），
    // 不需要在这里 replace 回执文案，也不需要在秘密框里回读内容。
    const nowText = secret ? "" : (boxText(el) || "").slice(0, 40);
    return out + (nowText && out.indexOf("框「") < 0 ? "\n（输入框现在是「" + nowText + "」）" : "")
      + pick.why
      + (args.submit ? said : "\n（已按用户要求填入，还没提交；用户明确要发送时再 press Enter" + submitHandle(dom, el) + "）");
  };
}