// 可信通道：把动作交给后台，后台用特权层（experiment API）投进 Gecko 的事件管线。
//
// 为什么要有这一层：content script 里 new MouseEvent(...) 派发出来的事件
// isTrusted 恒为 false。站点看一眼这一位就知道不是人点的，直接丢（爱奇艺搜索、
// 部分政务/银行站点都这样）。合成事件能做到的事有上限，到这就到顶了。
//
// 设计约束：
//   · 这层是"增强"不是"前提"。没开 about:config 时后台会明确说"没有特权层"，
//     这里就永久标记不可用，之后每次调用零成本直接返回 false，不再反复试。
//   · 不自己编结果。投出去了就是投出去了，没投出去要把原因带上去，
//     让回执能说"这次是合成事件，站点可能不认"。
//   · 一次失败不等于永久失败（页面可能还在加载、标签页可能刚切走），
//     所以只有"后台根本没有这个能力"才锁死，其余错误只记原因。

const KEY = { Enter: 13, Tab: 9, Escape: 27, " ": 32, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39 };

export function makeTrusted(browserApi) {
  // 0 未知 / 1 可用 / -1 这个浏览器里根本没有（锁死）
  let state = 0;
  let why = "";
  let lastTry = 0;

  async function call(kind, args) {
    if (state < 0) return { ok: false, why };
    if (!browserApi || !browserApi.runtime || typeof browserApi.runtime.sendMessage !== "function") {
      state = -1; why = "这里没有 runtime 通道"; return { ok: false, why };
    }
    // 网络/装载类错误可能只是暂时的：500ms 内不重复问，避免每个动作都白跑一趟。
    if (state === 0 && lastTry && Date.now() - lastTry < 500) return { ok: false, why: why || "刚试过，还没通" };
    lastTry = Date.now();
    let res = null;
    try {
      res = await browserApi.runtime.sendMessage({ __miyu: true, op: "trusted", kind, args });
    } catch (e) {
      why = String((e && e.message) || e);
      return { ok: false, why };
    }
    if (!res || res.ok !== true) {
      why = String((res && (res.why || (res.error && res.error.message))) || "后台没回话");
      // "没有特权层"是结构性缺失，锁死；其余只记原因，下一次还试。
      if (/没有特权层|experiments|not available|undefined/i.test(why)) state = -1;
      return { ok: false, why };
    }
    state = 1; why = "";
    return { ok: true, why: "" };
  }

  // 点一次。坐标是视口坐标，和 getBoundingClientRect 同口径。
  function tap(x, y, opts) {
    return call("mouse", Object.assign({ x, y }, opts || {}));
  }
  function key(name, shift) {
    const code = KEY[name];
    if (!code) return Promise.resolve({ ok: false, why: "这个键没有对应键码：" + name });
    return call("key", { keyCode: code, charCode: 0, modifiers: shift ? 2 : 0 });
  }
  function text(s) {
    return call("text", { text: s });
  }

  return { tap, key, text, stateOf: () => state, whyOf: () => why };
}

// "先试可信、否则合成"这一判断只写一次：指针族的 click/dblclick/rightclick
// 和以后要加的动作都用它，不在每个动作里各写一遍"if 可信 ... else 合成"。
export function makeTrustTap(dom) {
  return async (spec, el) => {
    const t = dom.trusted;
    if (!t || !spec.trust) return "";
    const c = centerOf(el);
    if (!c) return "";
    const r = await t.tap(c[0], c[1], { button: spec.btn || 0, count: spec.count || 1 });
    // 成功就不再发合成事件——两次点击会把"加购物车"点成两件。
    return r.ok ? "trusted" : "合成（" + r.why + "）";
  };
}

// 回执要能区分"这次站点认得出是人点的"和"这次是合成的、可能被丢"。
// 这不是装饰：站点丢了输入而回执说"点了"，模型会一路错下去。
export const trustSaid = (mode) => (mode === "trusted"
  ? "\n（可信事件：站点分辨不出是脚本点的）"
  : mode ? "\n（" + mode + "：站点如果检查 isTrusted，这次可能不认）" : "");

// 元素中心点。算不出来（没有布局）就返回 null——不能拿 (0,0) 冒充中心。
export function centerOf(el) {
  const r = el.getBoundingClientRect();
  if (!r || !r.width || !r.height) return null;
  return [r.left + r.width / 2, r.top + r.height / 2];
}
