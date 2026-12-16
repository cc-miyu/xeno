// 活任务表只有一种关法：能停就停，失败也不留尸体。会话与识屏共用。
import { safeCall } from "../core/safe.js";

function stopLive(live, id) {
  if (!id) return stopAllLive(live);
  const task = live.get(id);
  if (task) safeCall(() => task.stop());
  live.delete(id);
  return { stopped: !!task, turnId: id };
}

function stopAllLive(live) {
  const n = live.size;
  for (const [id, task] of live) {
    safeCall(() => task.stop());
    live.delete(id);
  }
  return { stopped: n };
}

// 一轮正常结束/异常结束的统一收尾：只删自己那张 turn，关一次，失败不盖原错误。
export function closeLive(live, id, turn) {
  if (live.get(id) === turn) live.delete(id);
  safeCall(() => turn.close());
}

// 会话和识屏都要暴露同一对 stop 入口；只包一次，不各自维护第二套。
export function liveControls(live) {
  return {
    stop: (id) => stopLive(live, id),
    stopAll: () => stopAllLive(live),
  };
}
