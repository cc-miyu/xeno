import { createClock } from "../../../core/index.js";
import { NON_RENDERED } from "./read.js";
import { makeFieldWatch } from "./field-watch.js";

// 动作回执：只观察动作前后真正变化的节点，不重读整页。
// 不可渲染标签表在 read.js（NON_RENDERED），read 摘正文与这里摘变化文字共用一份。

// 动效、展开、勾选最常改的是这些属性；用 need 点名，别让每个 data-* 都来敲门。
const DIFF_ATTRS = ["class", "style", "hidden", "open", "value", "aria-expanded", "aria-pressed", "aria-selected", "aria-hidden", "disabled"];

// 有变化就只说变化，措辞由观测事实决定，不复用一句万能话术。
function sayChange(label, before, after, rows) {
  const bits = [];
  if (after.url !== before.url) bits.push("URL → " + after.url);
  else if (after.title !== before.title) bits.push("标题 → " + after.title);
  if (rows.length) bits.push(rows.join("；"));
  return bits.length ? label + "\n【变化】" + bits.join(" · ") : "";
}

// 没变化时必须说清“看了多久、看了什么、因此不能断言什么”。
// 以前这里写“没有可见变化”，把 290ms 的观测说成对整页的结论，
// 上游只能靠字符串替换去猜（actions.js 就真的 replace 过这句），一层盖一层。
function sayQuiet(label, span, expect) {
  return label
    + "\n【变化】观察窗 " + span + "ms 内未检出（DOM 节点/属性/文本 + 输入框取值 + URL + 标题）"
    + (expect ? "\n（发起时已标注预期：" + expect + "；没等到就先 read 看当前页）" : "")
    + "\n（这是观测事实，不是页面状态断言：延迟渲染、iframe 内变化、纯样式变化都不在此窗口）";
}

// 动作之后的观测收口：等一个窗口、拿变化、必要时补等地址变化、出回执。
// 单独成函数是因为它回答的是"刚才那一下到底动没动页面"，
// 和"怎么挂 MutationObserver"是两件不同的事；混在一个函数里会一路长胖。
async function observeAfter({ d0, clock, pageInfo, finish, pause, expect, label, tail }) {
  // 有变化就立刻收尾；40ms 只是"页面一直没动静"时的上限，不是每次都要交的税。
  if (pause) await Promise.race([d0.first, clock.sleep(pause)]);
  else await Promise.resolve();
  const rows = finish();
  let after = pageInfo();
  // SPA 路由是异步的：点下去先什么都不变，几十毫秒后地址才换。
  // 只在"什么都没看到"时再等一次地址变化。这个窗口是观测范围的一部分，
  // 必须写进回执——不能说"没有变化"，只能说"在这段时间里没看到变化"。
  let extra = 0;
  if (!rows.length && after.url === d0.at.url) {
    await clock.sleep(250);
    extra = 250;
    const again = pageInfo();
    if (again.url !== d0.at.url) after = again;
  }
  const said = sayChange(label, d0.at, after, rows);
  if (said) return said + tail;
  // 诚实回执：说清"看了多久、看的是什么、所以不能断言什么"。
  // 以前这里直接写"没有可见变化"，把 290ms 的观测说成了对整页的结论，
  // 于是上游只能靠字符串替换去猜（actions.js 就真的去 replace 这句），
  // 一层盖一层，最后没人知道页面到底变没变。
  return sayQuiet(label, pause + extra, expect) + tail;
}

export function makeDiff(w, d, pageInfo, hub) {
  const clock = createClock({});
  const fields = makeFieldWatch(d);
  const MAX_ROWS = 6;
  const MAX_NODES = 256;

  // 只取新增子树前 80 个字符，别先把 1MB 容器的 textContent 拼出来再截断。
  // SPA 一次挂大容器时，这个差别就是“读 80 字”与“读整段”的差别。
  function firstText(node, max) {
    let out = "";
    let seen = 0;
    const walk = (n) => {
      if (!n || out.length >= max || seen >= MAX_NODES) return;
      seen += 1;
      if (n.nodeType === 3) {
        const parent = n.parentElement;
        // 新增节点在 MutationObserver 回调里还没布局，isShown 会把它们全判成不可见，
        // 于是“点了但插入了新条目”永远回执“没有可见变化”。这里只排掉不可渲染标签。
        if (!parent || NON_RENDERED.has(parent.localName)) return;
        out += String(n.nodeValue || "").slice(0, max - out.length);
        return;
      }
      if (n.nodeType === 1 && NON_RENDERED.has(n.localName)) return;
      for (let c = n.firstChild; c && out.length < max; c = c.nextSibling) walk(c);
    };
    walk(node);
    return out.replace(/\s+/g, " ").trim().slice(0, max);
  }

  function begin() {
    const rows = [];
    const vals = fields.snapshot();
    let off = null;
    // 第一帧有变化就醒：动作层原来固定睡 40ms 才去看结果，页面其实早就变了。
    // 这个 promise 在第一次变化批次末尾 resolve，没变化时由 withDiff 的计时兜底。
    let wake = null;
    const first = new Promise((res) => { wake = res; });
    if (hub) {
      // 订阅页面唯一的那个变化源；hub 按 need 过滤，只把这里点名的属性与结构变化送过来。
      off = hub.subscribe({ attrs: DIFF_ATTRS }, (list) => {
        for (const m of list) {
          if (rows.length >= MAX_ROWS) break;
          if (m.type === "characterData") {
            const t = firstText(m.target, 80);
            if (t) rows.push("改：" + t);
          } else if (m.type === "attributes" && m.attributeName === "aria-expanded") {
            // 菜单/下拉最常这么开：只翻一个 aria-expanded，DOM 一个字都不加，
            // 以前这里收不到任何行，成功展开也回“没有可见变化”（GitHub 搜索框就是）。
            rows.push(String(m.target.getAttribute("aria-expanded")) === "true" ? "展开了" : "收起了");
          } else if (m.type === "childList") {
            // 只收前 6 条：最后本来只展示 6 行，没必要把长 SPA 的全部新增节点留在数组里。
            for (const n of m.addedNodes || []) {
              if (rows.length >= MAX_ROWS) break;
              const t = firstText(n, 80);
              if (t) rows.push("增：" + t);
            }
          }
        }
        if (wake) { const f = wake; wake = null; f(); }
      });
    }
    return { at: pageInfo(), first,
      stop: () => {
        if (off) { const f = off; off = null; f(); }
        fields.diff(vals, rows, MAX_ROWS);
        return rows.slice(0, MAX_ROWS);
      } };
  }

  return async function withDiff(label, fn, waitMs, expect) {
    const d0 = begin();
    let stopped = false;
    const finish = () => {
      if (stopped) return [];
      stopped = true;
      return d0.stop();
    };
    try {
      // fn 可以只做事（返回 undefined），也可以带一句"观测不到的事实"回来。
      // 以前这里把 fn 的返回值直接丢掉，于是 action 层写好的"这次是合成事件、
      // 站点可能不认"被观测层吞了——回执照样说"点了"，模型一路错下去。
      // 现在只认 {tail} 一种形状：做事的地方仍可以什么都不返回。
      const out = await fn();
      const tail = out && typeof out === "object" && typeof out.tail === "string" ? out.tail : "";
      // 0 表示这一步可能触发导航：只收同步/微任务内的变化，绝不把返回拖到页面卸载之后。
      const pause = waitMs === 0 ? 0 : (waitMs == null ? 40 : waitMs);
      return await observeAfter({ d0, clock, pageInfo, finish, pause, expect, label, tail });
    } finally {
      // 动作抛错、页面导航、pageInfo 抛错都必须断开 observer；否则每失败一次
      // 就多一个观察 body 的 MutationObserver 和一份 rows 数组。
      finish();
    }
  };
}
