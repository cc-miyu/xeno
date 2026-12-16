import spec from "../../../../../contracts/relay.json" with { type: "json" };
import { fail, cancelReader } from "../../../../core/index.js";

const MAX_BUF = Math.max(4096, Number(spec.maxMessageBytes) || 262144);
// 服务端每 60 秒发一次 ping；90 秒还没有任何帧，说明连接已经半开/被中间层挂死。
const READ_IDLE_MS = 90000;

function validCommand(ev) {
  return !!ev && typeof ev === "object" && typeof ev.id === "string" && typeof ev.cmd === "string";
}

export function createAttach({ clock, log, enqueue, cancelCommand, isStopped, setState, setCtrl }) {
  return async function attach(base, token) {
    const ac = new AbortController();
    setCtrl(ac);
    const res = await fetch(base + spec.paths.attach, {
      // token 走头，不进 URL：URL 会出现在日志、历史、代理记录里。
      headers: { Accept: "text/event-stream", "X-Miyu-Token": token }, cache: "no-store", signal: ac.signal,
    });
    if (!res.ok || !res.body) throw fail("E_NET", { status: res.status, message: "连中转被拒：" + res.status });
    setState("on");
    log.info("relay attached", { base });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    const abortRead = () => cancelReader(reader);
    ac.signal.addEventListener("abort", abortRead, { once: true });
    try {
      while (!isStopped() && !ac.signal.aborted) {
        const idleTurn = clock.turn({ turnMs: READ_IDLE_MS });
        const part = await Promise.race([
          reader.read(),
          new Promise((resolve) => {
            idleTurn.signal.addEventListener("abort", () => resolve("idle"), { once: true });
          }),
        ]);
        idleTurn.stop();
        if (part === "idle") {
          log.warn("relay read idle, reconnect", { ms: READ_IDLE_MS });
          break;
        }
        if (!part || part.done) break;
        buf += dec.decode(part.value, { stream: true });
        if (buf.length > MAX_BUF) {
          // 半行无限增长会把侧栏内存吃完；宁可断线重连，也不缓存。
          log.warn("relay line too large, reconnect", { bytes: buf.length });
          buf = "";
          break;
        }
        let start = 0;
        let nl = buf.indexOf("\n");
        while (nl >= 0) {
          const line = buf.slice(start, nl).trim();
          start = nl + 1;
          nl = buf.indexOf("\n", start);
          if (!line.startsWith("data:")) continue;
          let ev = null;
          try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
          if (ev && ev.cancel === true && typeof ev.id === "string") {
            cancelCommand(ev.id);
            continue;
          }
          if (!validCommand(ev)) {
            log.warn("relay bad frame", { id: ev && ev.id });
            continue;
          }
          enqueue(base, token, ev);
        }
        if (start) buf = buf.slice(start);
      }
    } finally {
      ac.signal.removeEventListener("abort", abortRead);
      setCtrl(null);
      setState("off");
      cancelReader(reader);
    }
  };
}
