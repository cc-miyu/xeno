import { createNet } from "../services/net.fetch/impl/net.js";

// B 侧服务进程：这里没有 DOM/browser/storage，只有纯网络与文本处理。
// 只接收可结构化克隆的参数；AbortSignal 由内核换成短 id，在这里复活。
const net = createNet();
const OPS = new Set(["fetchText", "search", "postJSON"]);
const signals = new Map();

export function revive(value, used) {
  if (value == null) return value;
  if (typeof value === "object" && value.__miyuSignal) {
    const id = String(value.__miyuSignal);
    let ctl = signals.get(id);
    if (!ctl) {
      // Worker 里的 fetch 只接受真正的 AbortSignal，不能拿一个带
      // addEventListener 的普通对象冒充；否则真实网络调用会直接 TypeError。
      ctl = new AbortController();
      signals.set(id, ctl);
      used.push(id);
    }
    if (value.aborted) ctl.abort();
    return ctl.signal;
  }
  if (Array.isArray(value)) return value.map((x) => revive(x, used));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v, used);
    return out;
  }
  return value;
}

if (typeof self !== "undefined") self.onmessage = async (ev) => {
  const m = ev && ev.data || {};
  if (m.type === "abort") {
    const ctl = signals.get(String(m.id));
    if (ctl) ctl.abort();
    return;
  }
  const id = m.id;
  const used = [];
  try {
    const argv = revive(m.args || [], used);
    if (!OPS.has(m.op)) throw Object.assign(new Error("没有这个 op"), { name: "MiyuError", code: "E_SERVICE_OP" });
    const fn = net[m.op];
    const value = await fn.apply(net, argv);
    self.postMessage({ id, ok: true, value });
  } catch (e) {
    self.postMessage({
      id,
      ok: false,
      error: {
        name: e && e.name, code: e && e.code, message: e && e.message,
        status: e && e.status, retryable: e && e.retryable, stage: e && e.stage,
      },
    });
  } finally {
    // 一次调用结束就把信号表清掉，长开 Worker 不随调用次数涨内存。
    for (const sid of used) signals.delete(sid);
  }
};
