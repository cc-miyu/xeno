import { dict } from "../../../core/table.js";
import { fail, safeCall } from "../../../core/index.js";
import { createActions } from "./actions.js";
import { createClip } from "./clip.js";
import { createDom } from "./dom.js";
import { makeTrusted } from "./trusted.js";
import { makeDiff } from "./diff.js";
import { createQuery } from "./query.js";
import { createHub } from "./hub.js";
import { makeRead, makeCandidates, isShown, isEditable } from "./read.js";
import { makeStorage } from "./storage.js";
import { makeWait } from "./wait.js";

// 错误跨边界时的唯一打包点。只挑“复现问题必须知道”的字段，长度按 4KB 截。
// 不在这里做任何判断、改写或降级：页面层怎么说的，上游就怎么看到。
const ERR_CAP = 4096;
const ERR_FIELDS = ["code", "message", "stage", "tool", "name", "url", "selector", "op", "at", "ms", "candidates", "got", "want"];
function packError(e) {
  const out = {};
  if (e && typeof e === "object") {
    for (const k of ERR_FIELDS) {
      if (k === "code" || k === "message") continue;
      const v = e[k];
      if (v === undefined || v === null || v === "") continue;
      out[k] = typeof v === "string" ? v.slice(0, 400) : v;
    }
  }
  out.code = (e && e.code) || "E_TOOL_FAIL";
  out.message = String((e && e.message) || e || "页面没有给出原因").slice(0, ERR_CAP);
  // 页面栈对定位“哪一行判断错了”是硬证据；只留前 8 帧，避免体积失控。
  if (e && typeof e.stack === "string" && e.stack) {
    out.stack = e.stack.split("\n").slice(0, 8).join("\n").slice(0, 1200);
  }
  return out;
}

// 页面动作表（act 用）：只登记动作本体；指针族和编辑族在各自文件里。
function makePageAct({ dom, actions, clip }) {
  return dict({
    click: actions.click, click_at: actions.click_at, hover_at: actions.hover_at, dblclick: actions.dblclick,
    rightclick: actions.rightclick, hover: actions.hover, focus: actions.focus, blur: actions.blur,
    check: (a) => actions.check(a, true), uncheck: (a) => actions.check(a, false),
    clear: (a) => { dom.setValue(dom.targetOf(a), ""); return "清空了输入框"; },
    select: (a) => {
      const el = dom.targetOf(a);
      if (el.tagName !== "SELECT") throw fail("E_TOOL_FAIL", { message: "select 只对下拉框；其他元素用 type" });
      return "选中了 " + dom.pickOption(el, a.value == null ? a.text : a.value);
    },
    submit: (a) => actions.submit(a, "submit"), reset: (a) => actions.submit(a, "reset"),
    drag: actions.drag,
    // press 一直只挂在 agent 上（browser_press 走的是它），没进 PAGE_ACT，
    // act{action:"press"} 必然报“页面层没有这个动作”。同一个动作没有两个入口的必要。
    press: actions.press,
    scroll_into_view: (a) => { const el = dom.targetOf(a); el.scrollIntoView({ block: "center", behavior: "instant" }); return "滚到了 " + JSON.stringify(dom.LABEL(el) || "目标"); },
    copy: async (a) => {
      const el = dom.targetOf(a);
      if (String(el.type || "").toLowerCase() === "password") throw fail("E_TOOL_FAIL", { message: "密码框的值不写入剪贴板" });
      if (el.select) el.select();
      return clip({ action: "write", text: String(el.value != null ? el.value : el.innerText || "") });
    },
    paste: async (a) => {
      const el = dom.targetOf(a);
      const got = await clip({ action: "read", raw: true });
      const text = String(got);
      if (!isEditable(el) && !["INPUT", "TEXTAREA"].includes(el.tagName)) {
        throw fail("E_TOOL_FAIL", { message: "这个元素不能粘贴文字：只能粘到 input / textarea / contenteditable" });
      }
      dom.setValue(el, text);
      return "粘贴了 " + text.length + " 字";
    },
    // 动作表必须覆盖“能派发的全部动作”。type 和 scroll 原来只挂在 OP 入口，
    // 结果是同一件“输入文字”两条路：handle('type') 能通，handle('act',{action:'type'}) 必报错。
    type: actions.type,
    scroll: actions.scroll,
  });
}

// 页面代理只做装配：DOM 索引、命令族和消息分发各自独立。
export function installPageAgent(env) {
  const w = env.window;
  const d = env.document;
  const browserApi = env.browser;
  if (!w || !d || !browserApi) return null;
  if (w.__miyuPageAgent) return w.__miyuPageAgent;

  const dom = createDom({ w, d, trusted: makeTrusted(browserApi) });
  const read = makeRead({ d, w, renumber: dom.renumber, bodyText: dom.bodyText, pageInfo: dom.pageInfo });
  const candidates = makeCandidates(dom.renumber);
  // 全页只有一个 MutationObserver，挂在 hub 上；wait 和 diff 各带自己的 need 去订阅。
  const hub = createHub(d);
  const withDiff = makeDiff(w, d, dom.pageInfo, hub);
  const storage = makeStorage(w);
  const actions = createActions(dom, withDiff);
  const query = createQuery(dom);
  const clip = createClip({ w, d });
  const waitFor = makeWait({ d, hub, deepAll: dom.deepAll, shown: isShown, bodyText: dom.bodyText, candidates });
  const PAGE_ACT = makePageAct({ dom, actions, clip });


  let opSeq = 0;
  const OP = dict({
    read, query, storage, clip,
    act: (a) => {
      // PAGE_ACT 是 null 原型字典（见 core/table.js），所以 [a.action] 取不到
      // constructor / toString / __proto__ 这些原型成员，"未知动作"必然是空。
      const fn = PAGE_ACT[a.action] || null;
      // 未知动作必须 fail-closed。以前返回 text + ok:true，模型会以为点成了，
      // 实际什么都没做；这里抛 E_TOOL_ARGS，让调用方拿到明确失败。
      if (!fn) throw fail("E_TOOL_ARGS", { message: "页面层没有这个动作：" + a.action + "（标签页/窗口动作走后台）" });
      return fn(a);
    },
    wait: (a, c) => waitFor(a, c), stop: () => "已停止页面等待",
    ping: () => ({ ...dom.pageInfo(), ready: true }),
  });
  // 动作只登记一份：PAGE_ACT 就是 OP 里同名 op 的实现，不再两处各挂一遍。
  for (const k of Object.keys(PAGE_ACT)) OP[k] = PAGE_ACT[k];

  // 只有会改动页面的动作才中止正在跑的 wait；read/query/storage/clip/ping
  // 是只读观察，不该把“页面正在等某元素出现”误判成被停止。wait 自己也不
  // 打断自己（连发两个 wait 由 stop 或超时收口）。
  // stop 不在“改动页面”的范畴，但它是显式停止指令，必须让正在等的 wait
  // 立刻收口——漏了它，stop 只会停住轮询的下一次 tick，wait 仍走到超时。
  const BREAKS_WAIT = new Set(["stop", "click", "type", "press", "scroll", "act"]);
  const waiters = new Set();

  async function handle(op, args) {
    // OP 同样是 null 原型字典：op:"constructor" 取到的是 undefined，
    // 不是 Object 本身；不会再回 {ok:true,data:{text:"[object Undefined]"}}。
    const fn = OP[op] || null;
    if (!fn) return { ok: false, error: { code: "E_TOOL_ARGS", message: "页面这边没有这个动作：" + op } };
    // 以前是“非 ping/read 就 ++”，导致 query/storage/clip 一进来就把 wait 取消。
    // 改动页面的动作到来时，当场叫醒所有正在等的 wait，它们自己看到 stop() 为真就收口。
    if (BREAKS_WAIT.has(op)) {
      opSeq += 1;
      for (const fn of Array.from(waiters)) safeCall(fn);
    }
    const seq = opSeq;
    const ctx = {
      stop: () => seq !== opSeq,
      onCancel: (fn) => { waiters.add(fn); return () => waiters.delete(fn); },
    };
    try {
      const data = await fn(args || {}, ctx);
      return { ok: true, data: typeof data === "string" ? { text: data } : data };
    } catch (e) {
      // 跨扩展边界只能是结构化数据，但绝不能是“丢掉一半的结构化数据”。
      // 以前只回 code + message.slice(0,200)：stage/tool/args/坐标/候选全丢，
      // 排障只能靠猜，于是下游开始加兜底、改文案、再补一层——问题就这样被吞掉。
      // 现在原样带走所有自证字段，长度按 4KB 上限截，不按 200 截。
      return { ok: false, error: packError(e) };
    }
  }

  browserApi.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.__miyu) return undefined;
    return handle(msg.op, msg.args);
  });
  safeCall(() => browserApi.runtime.sendMessage({ __miyu: true, op: "hello", args: dom.pageInfo() }).catch(() => {}));
  // 这里按名字暴露动作函数（click/type/press/scroll），供同扩展的调用方
  // 在隔离世界里直接调；它们不经过 runtime 消息，所以网页 main world 摸不到。
  // actionNames 是 PAGE_ACT 的实际键集，供契约测试和诊断读取。
  w.__miyuPageAgent = { read, click: actions.click, type: actions.type, press: actions.press, scroll: actions.scroll, query, storage, clip, handle, actionNames: Object.freeze(Object.keys(PAGE_ACT)) };
  return w.__miyuPageAgent;
}
