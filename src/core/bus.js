import busSpec from "../../contracts/bus.json" with { type: "json" };
import { wrap, fail } from "./errors.js";
import { later, cancelLater } from "./clock.js";
import { noopLog } from "./log.js";

export const V = busSpec.version;

function makePending(opt) {
  const pending = new Map();
  let seq = 0;
  let gone = false;

  const settle = (id, fn) => {
    const box = pending.get(id);
    if (!box) return;
    pending.delete(id);
    if (box.timer) cancelLater(box.timer);
    fn(box);
  };

  const rejectAll = (message) => {
    pending.forEach((box) => {
      if (box.timer) cancelLater(box.timer);
      box.reject(fail("E_CANCEL", { message }));
    });
    pending.clear();
  };

  const next = () => (seq += 1);

  const request = (op, args, ms, send) => {
    if (gone) return Promise.reject(fail("E_CANCEL", { message: opt.gone }));
    const id = opt.id(next());
    return new Promise((resolve, reject) => {
      const box = { id, resolve, reject, timer: null };
      pending.set(id, box);
      if (Number(ms) > 0) {
        box.timer = later(Number(ms), () => {
          settle(id, (b) => b.reject(fail("E_TIMEOUT", { message: opt.timeout(op), op })));
        });
      }
      let sent = false;
      let err = null;
      try {
        send({ v: V, id, op, args: args || {}, deadline: Number(ms) > 0 ? Date.now() + Number(ms) : 0 });
        sent = true;
      } catch (e) {
        err = e;
      }
      if (!sent) {
        settle(id, (b) => b.reject(wrap(err || fail("E_INTERNAL", { message: opt.sendFail }), "E_INTERNAL")));
      }
    });
  };

  const close = (message) => {
    gone = true;
    rejectAll(message);
  };

  return { pending, settle, rejectAll, request, close, next, isGone: () => gone };
}

function makeServer(port, o, log) {
  const ops = new Map();
  const core = makePending({
    // 同一端口内用递增序号已经唯一；Date.now 只负责墙钟时间，不该进 id 热路径。
    id: (n) => (o.prefix || "m") + "-" + n,
    timeout: (op) => "等后台回话超时（" + op + "）",
    gone: "这条连接已经关了",
    sendFail: "这条连接已经断了",
  });

  const reshape = (raw) => raw && typeof raw === "object" && !!raw.id && (raw.ok !== undefined || !!raw.error);
  const send = (m) => {
    if (core.isGone()) return false;
    try { port.send(m); return true; } catch (e) { return false; }
  };

  const reply = (id, ok, data, error) => {
    if (!id) return;
    if (ok) send({ v: V, id, ok: true, data: data === undefined ? null : data });
    else send({ v: V, id, ok: false, error: error || { code: "E_INTERNAL", message: "没有给出原因" } });
  };

  const off = port.listen((raw) => {
    if (!raw || typeof raw !== "object") return;
    if (raw.v && raw.v !== V) {
      core.rejectAll("协议版本对不上（对面 v" + raw.v + "，这边 v" + V + "），重装一次扩展");
      return;
    }
    const op = String(raw.op || "");
    if (op.startsWith(busSpec.eventPrefix)) {
      const fn = ops.get(op.slice(busSpec.eventPrefix.length));
      if (fn) {
        try { fn(raw.args || {}, { event: true }); } catch (e) { log.warn("event handler failed", { op }); }
      }
      return;
    }
    if (reshape(raw)) {
      if (raw.ok === false || raw.error) core.settle(raw.id, (b) => b.reject(wrap(raw.error, "E_INTERNAL")));
      else core.settle(raw.id, (b) => b.resolve(raw.data));
      return;
    }
    if (!raw.id) return;
    const fn = ops.get(op);
    if (!fn) {
      reply(raw.id, false, undefined, { code: "E_TOOL_ARGS", message: "后台没有这个操作：" + op });
      return;
    }
    // 18.0：队列微任务直接派发，不再为每次调用额外造一条 Promise 链。
    queueMicrotask(() => {
      const bad = (e) => {
        const err = wrap(e, "E_INTERNAL");
        reply(raw.id, false, undefined, {
          code: err.code, message: err.message, stage: err.stage, traceId: err.traceId,
        });
      };
      try {
        const out = fn(raw.args || {}, { id: raw.id, deadline: raw.deadline, raw });
        if (out && typeof out.then === "function") out.then((data) => { try { reply(raw.id, true, data); } catch (e) { bad(e); } }, bad);
        else reply(raw.id, true, out);
      } catch (e) { bad(e); }
    });
  });

  return {
    V,
    request: (op, args, ms) => core.request(op, args, ms, send),
    on(op, handler) {
      const key = String(op);
      ops.set(key, handler);
      return () => ops.delete(key);
    },
    emit(topic, data) {
      send({ v: V, id: "e-" + core.next(), op: busSpec.eventPrefix + topic, args: data || {} });
    },
    dispose() {
      core.close("这条连接关了");
      ops.clear();
      if (off) off();
    },
  };
}

function makeClient(port, o, log) {
  const topics = new Map();
  const core = makePending({
    id: (n) => (o.prefix || "c") + "-" + n,
    timeout: (op) => "面板等后台回话超时（" + op + "）",
    gone: "这条连接已经关了",
    sendFail: "这条连接已经断了",
  });

  const off = port.listen((raw) => {
    if (!raw || typeof raw !== "object") return;
    // 协议版本必须在 client 侧也校验。以前只有 server 校验，升级时
    // server 会拒绝新请求、client 却继续接受旧格式的回包，形成单向兼容。
    if (raw.v && raw.v !== V) {
      core.rejectAll("协议版本对不上（这边 v" + V + "，对面 v" + raw.v + "），重装一次扩展");
      return;
    }
    if (raw.id && core.pending.has(raw.id)) {
      if (raw.ok === false || raw.error) core.settle(raw.id, (b) => b.reject(wrap(raw.error, "E_INTERNAL")));
      else core.settle(raw.id, (b) => b.resolve(raw.data));
      return;
    }
    if (!raw.op) return;
    const op = String(raw.op);
    if (!op.startsWith(busSpec.eventPrefix)) return;
    const topic = op.slice(busSpec.eventPrefix.length);
    const fn = topics.get(topic);
    if (!fn) return;
    try { fn(raw.args || {}); } catch (e) { log.warn("topic handler failed", { topic }); }
  });

  return {
    V,
    request: (op, args, ms) => core.request(op, args, ms, (m) => { port.send(m); }),
    on(topic, fn) {
      topics.set(String(topic), fn);
      return () => topics.delete(String(topic));
    },
    close(reason) {
      core.close(reason || "连接关了");
      topics.clear();
      if (typeof off === "function") off();
    },
  };
}

export const createServerBus = (port, opt) => makeServer(port, opt || {}, (opt && opt.log) || noopLog);
export const createClientBus = (port, opt) => makeClient(port, opt || {}, (opt && opt.log) || noopLog);
