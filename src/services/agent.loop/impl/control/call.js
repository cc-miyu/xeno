import { CACHEABLE, fingerprint } from "./cache.js";
import { exhausted } from "./task.js";

// 页面层回执已经写明“这一下动没动页面”（browser.page/impl/diff.js）：
// 有变化是「【变化】…」，观察窗内没看到是「【变化】观察窗 …ms 内未检出…」。
// 只有会产出这种回执的动作才算进展；read/wait 这类不报变化的工具不参与，
// 不影响计数。参数指纹只认“紧邻两次一模一样”，交替 read 或换个参数就会
// 把计数清零，所以原地打转必须同时看这个页面事实。
const CHANGE = "【变化】";
const QUIET = "【变化】观察窗 ";
export function progressOf(text) {
  const s = String(text || "");
  if (!s.includes(CHANGE)) return "";
  return s.includes(QUIET) ? "quiet" : "change";
}

export function beginCall(task, name, args, now, tabKey) {
  // 只读缓存必须带页身份：同一轮里用户手动切页后，同参数 read 不能复用
  // 上一页的正文，否则模型会拿旧编号去操作新页。非页工具不传 tabKey，
  // 保持原 fingerprint 语义。
  const fp = fingerprint(name, args, tabKey);
  const stop = exhausted(task, now);
  if (stop) {
    return {
      fp, blocked: stop,
      why: stop === "E_TIME" ? "任务已经超过本轮时间预算" : "任务已经用完成本预算",
    };
  }
  // 前置候选过滤的执行端闭环：模型只能调用本轮目录里实际下发的命令。
  // 不是“相信提示词”，而是执行前再核一次 allowlist；越界时给出可用集合，
  // 让模型下一步换路，而不是把未暴露的高风险命令直接放进来。
  const allowed = task.allowed;
  if (task.strict && !allowed.includes(String(name || ""))) {
    return {
      fp, blocked: "E_TOOL_ROUTE",
      why: "本轮候选没有 " + String(name || "") + "；可用：" + allowed.join(" / ")
        + "。先 read，或改用候选里的命令。",
    };
  }
  const cacheable = CACHEABLE.has(String(name || ""));
  if (cacheable && task.cache.has(fp)) {
    task.cached += 1;
    return { fp, cacheable, cached: task.cache.get(fp) };
  }
  if (cacheable && task.inflight.has(fp)) {
    // 并发复用同一只在途调用，预算上也占一次名额。
    task.calls += 1;
    return { fp, cacheable, inflight: task.inflight.get(fp) };
  }
  const repeat = task.lastFp === fp ? task.repeatStreak + 1 : 0;
  task.lastFp = fp;
  task.repeatStreak = repeat;
  task.calls += 1;
  return { fp, cacheable, repeat };
}

export function acceptCall(task, fp, name, text) {
  task.okCalls += 1;
  task.failStreak = 0;
  task.lastFail = "";
  const pg = progressOf(text);
  if (pg === "quiet") task.quietStreak = (Number(task.quietStreak) || 0) + 1;
  else if (pg === "change") task.quietStreak = 0;
  // 只有同一 fp 的成功才算销账；换一条动作做成不能让整轮失败历史消失。
  // failures 仍保留总次数，failureBy 里留的是尚未被同一调用成功覆盖的失败。
  task.failureBy.delete(fp);
  if (CACHEABLE.has(String(name || ""))) {
    task.cache.set(fp, String(text || ""));
  } else {
    // 任何会改页面/导航/等待的动作都可能让旧正文过期；成功一次就清掉
    // 只读缓存，避免下一轮 read 复用点击前的幽灵结果。
    task.cache.clear();
  }
  task.inflight.delete(fp);
}

export function failCall(task, fp, name) {
  task.failures += 1;
  task.failureBy.set(fp, (task.failureBy.get(fp) || 0) + 1);
  task.failStreak = task.lastFail === fp ? task.failStreak + 1 : 1;
  task.lastFail = fp;
  task.inflight.delete(fp);
  // 同一个 fp 失败时，旧结果已经不可信；下一次合法重试必须重新取。
  // 写/导航/等待失败还可能改页面，所以整张只读缓存一起清。
  task.cache.delete(fp);
  if (name && !CACHEABLE.has(String(name))) task.cache.clear();
}
