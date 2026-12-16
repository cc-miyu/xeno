import { isMiyu, nowMs as now } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { laneMeta } from "./policy.js";

export const whyOf = (e) => {
  const err = isMiyu(e) ? e : coerce(e, "E_NET");
  return (err.code || "E_NET") + " · " + String(err.message || "没接上");
};

// 每条返回都要带同一组调度统计；集中一处，避免部分返回和正常返回慢慢漂移。
export const laneStats = (st) => ({
  switches: st.switches,
  hedged: st.hedged,
  activePeak: st.activePeak,
  released: st.released,
  lanes: laneMeta(st.lanes, st.startedAt),
});

export function makeRunState() {
  return {
    finished: false,
    primary: null,
    emitted: "",
    think: "",
    switches: 0,
    hedged: 0,
    hedgeStarted: false,
    active: 0,
    activePeak: 0,
    released: 0,
    othersReleased: false,
    startedAt: now(),
    lanes: new Map(),
    watch: null,
    hedgeTimer: null,
    hedgeFallback: null,
  };
}
