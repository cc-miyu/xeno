import { fail, later, nowMs as now } from "../../../core/index.js";
import { failoverOf, hedgeOf, stallOf } from "./policy.js";

// 看门狗只负责“首字/静默超时”和“下一条备用”，1 秒精度足够；
// 250ms 一次在 4GB 机器上纯属白烧 CPU。
const WATCH_MS = 1000;
const HEDGE_SLACK_MS = 5;
const HEDGE_RETRY_MS = 250;

export function createWatchdog(run) {
  const { st, t } = run;

  const watch = () => {
    st.watch = null;
    if (st.finished) return;
    const p = st.primary;
    if (!p) {
      if (!run.startNext(null)) run.failAll(null);
    } else if (!p.done && !p.released) {
      if (!p.firstAt && !st.hedgeStarted) run.hedge();
      const whyId = failoverOf(p, st.lanes.size, now(), t);
      if (whyId) {
        const s = stallOf(t);
        const why = whyId === "first"
          ? "主模型 " + Math.round(s.firstByteMs / 1000) + " 秒没出首字"
          : "主模型 " + Math.round(s.stallMs / 1000) + " 秒没出新字";
        run.releaseLane(p, why);
        st.primary = null;
        run.markSwitch();
        // 对冲线已经起跑时，不能因为 startNext() 跳过 started 的 lane
        // 就把还在流式的备用一起判死；先让它接管，等它自己的首字/静默。
        const backup = Array.from(st.lanes.values()).find((x) => x !== p && x.started && !x.done && !x.released);
        if (backup) {
          run.become(backup, why + "，备用接管");
          return;
        }
        if (!run.startNext(p)) run.failAll(fail("E_STREAM_CUT", { message: why + "，备用也接不上" }));
      }
    }
    if (!st.finished) {
      // 看门狗默认 1s；但在“主模型还没出首字、对冲还没启动”这段，
      // 下一次醒来的时间直接对齐对冲截止点，避免对冲定时器被事件循环
      // 迟到 1ms 就白等一整秒。
      let ms = WATCH_MS;
      const cur = st.primary;
      // 下一次醒来的时间对齐首字/静默截止点，而不是固定等满 1 秒；
      // 对冲已经开始时也要对齐，否则首字超时会晚发现最多 1 秒。
      if (cur && !cur.done && !cur.released) {
        const s = stallOf(t);
        const due = !cur.firstAt ? cur.startedAt + s.firstByteMs : (cur.lastAt || cur.startedAt) + s.stallMs;
        const left = due - now();
        if (left >= 0 && left < ms) ms = Math.max(1, left);
      }
      st.watch = later(ms, run.watch);
    }
  };

  const startTimers = () => {
    st.hedgeTimer = later(Math.max(0, hedgeOf(t) - HEDGE_SLACK_MS), () => { st.hedgeTimer = null; run.hedge(); });
    // 对冲定时器偶尔会被事件循环整体挤后；再挂一颗独立的兜底，
    // 只晚 250ms，不依赖 1s 看门狗，避免 p99 掉到 2.5s。
    st.hedgeFallback = later(hedgeOf(t) + HEDGE_RETRY_MS, () => { st.hedgeFallback = null; run.hedge(); });
    st.watch = later(WATCH_MS, run.watch);
  };

  return { watch, startTimers };
}
