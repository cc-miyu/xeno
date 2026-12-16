import { safeCall } from "../../../../core/index.js";

const MAX_INFLIGHT = 4;
const MAX_QUEUE = 256;

// 终端命令有顺序语义：只读/取网页最多 4 件并发；一旦有写动作在跑，
// 新的命令必须等它落地，避免 click/type 互相抢同一页。
export function createQueue({ getCfg, clock, registry, executor, log, canceled, activePlans, isStopped, postReply, exec }) {
  const queue = [];
  let active = 0;
  let unsafeActive = 0;

  function prepare(ev) {
    try {
      const p = registry.normalizeCall("miyu", { cmd: ev.cmd, body: ev.body });
      return {
        ev, p, error: "",
        safe: !p.error && typeof executor.parallelSafe === "function" && executor.parallelSafe(p.name),
      };
    } catch (e) {
      return { ev, p: null, error: String((e && e.message) || e), safe: false };
    }
  }

  function cancelCommand(id) {
    let queued = false;
    for (let i = queue.length - 1; i >= 0; i -= 1) {
      if (queue[i] && queue[i].ev && queue[i].ev.id === id) {
        queue.splice(i, 1);
        queued = true;
      }
    }
    const activeNow = activePlans.has(id);
    // 只登记“确实排过队或在跑”的 id。否则命令早已完成时，每次终端的
    // 超时取消都会往 Set 里塞一个新 id，进程不重启就永远不回收。
    if (!queued && !activeNow) return false;
    canceled.add(id);
    const plan = activePlans.get(id);
    if (plan && plan.turn) safeCall(() => plan.turn.close());
    // 队列里的已摘掉，之后不会再有 pump 去 delete；这里当场回收。
    if (!activeNow) canceled.delete(id);
    return true;
  }

  function pump() {
    while (!isStopped() && queue.length && active < MAX_INFLIGHT) {
      const next = queue[0];
      if (unsafeActive > 0) break;
      if (!next.safe && active > 0) break;
      queue.shift();
      if (canceled.has(String(next.ev.id))) {
        canceled.delete(String(next.ev.id));
        continue;
      }
      const turn = clock.turn({ turnMs: Number(getCfg().turnMs) || 60000 });
      next.turn = turn;
      const id = String(next.ev.id);
      activePlans.set(id, next);
      active += 1;
      if (!next.safe) unsafeActive += 1;
      exec(next.base, next.token, next).finally(() => {
        active -= 1;
        if (!next.safe) unsafeActive -= 1;
        pump();
      });
    }
  }

  function enqueue(base, token, ev) {
    if (isStopped()) return;
    const id = String(ev.id);
    if (canceled.has(id)) return;
    if (queue.length >= MAX_QUEUE) {
      log.warn("relay queue full, drop command", { id });
      postReply(base, token, id, false, "侧栏命令队列满：先等这一批跑完").catch(() => {});
      return;
    }
    const plan = prepare(ev);
    queue.push(Object.assign({ base, token }, plan));
    pump();
  }

  return { enqueue, pump, cancelCommand, queue };
}
