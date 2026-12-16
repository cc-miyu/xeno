import { exhausted } from "./task.js";

const MAX_REFLECTIONS = 16;

function dimension(id, label, ok, issue) {
  return { id, label, ok: Boolean(ok), issue: ok ? "" : String(issue || "") };
}

// 固定五个维度，别让模型“全面检查”变成什么都只查一点。
// stage=tool 只看动作与证据；stage=final 才看输出。
export function reflectNode(task, stage, extra, now) {
  if (!task) return { stage, dimensions: [], issues: [], level: 0, note: "" };
  const text = String((extra && extra.text) || "").trim();
  const repeat = Number(extra && extra.repeat) || 0;
  const quiet = Number(task.quietStreak) || 0;
  const goalOk = Boolean(String(task.goal || "").trim());
  const evidenceOk = task.mode === "chat" || task.okCalls > 0 || !task.steps;
  const actionOk = task.failStreak === 0 && repeat < 2 && quiet < 2;
  const budgetOk = !exhausted(task, now);
  const outputOk = stage !== "final" || Boolean(text);
  const issues = [];
  const dims = [
    dimension("goal", "目标一致", goalOk, "原始目标为空，先明确要做什么"),
    dimension("evidence", "有工具证据", evidenceOk, "还没有拿到可引用的工具结果"),
    dimension("action", "动作有效", actionOk, "连续失败或同一动作重复"),
    dimension("budget", "预算充足", budgetOk, "步数/调用/时间预算已经用尽"),
    dimension("output", "输出完整", outputOk, "最终输出为空"),
  ];

  if (!goalOk) issues.push({ id: "goal", level: 3, text: dims[0].issue });
  if (!evidenceOk) issues.push({ id: "evidence", level: 2, text: dims[1].issue });
  if (!actionOk) {
    const level = task.failStreak >= 2 || repeat >= 2 || quiet >= 2 ? 3 : 1;
    const why = task.failStreak
      ? task.failStreak + " 次连续失败"
      : (quiet >= 2 ? "连续 " + quiet + " 次动作页面没有变化" : "同一动作重复 " + repeat + " 次");
    issues.push({ id: "action", level, text: why + "；先换路径，不要原地重试" });
  } else if (repeat === 1) {
    issues.push({ id: "repeat", level: 1, text: "同一动作已经做过一次；确认状态真的变了再重试" });
  }
  if (!budgetOk) issues.push({ id: "budget", level: 3, text: dims[3].issue });
  if (!outputOk) issues.push({ id: "output", level: 2, text: dims[4].issue });

  const level = issues.reduce((max, row) => Math.max(max, row.level), 0);
  let note = "";
  if (level > 0) {
    const head = level >= 3 ? "停止重复，保留已经确认的结果" : level === 2 ? "先换路径，再失败就回滚" : "先修正这一点再继续";
    note = "（节点反思）" + issues.map((row) => row.text).join("；") + "。" + head + "。";
  }
  return { stage, dimensions: dims, issues, level, note };
}

export function recordReflection(task, refl, now) {
  if (!task || !refl || refl.level <= 0) return;
  task.reflections.push({
    at: Number(now) || 0,
    stage: refl.stage,
    level: refl.level,
    issues: refl.issues.map((row) => row.id + ":" + row.text),
  });
  if (task.reflections.length > MAX_REFLECTIONS) task.reflections.shift();
}

export function rollbackNote(task) {
  const last = task && task.reflections && task.reflections[task.reflections.length - 1];
  return "（节点反思·回滚）已回到上一个稳定点；不要重放刚才的动作。"
    + (last ? " 触发项：" + last.issues.join("；") + "。" : "");
}
