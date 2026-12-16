// 结束三重审计：目标对齐、过程合规、产出可用。它不是“模型再想一遍”，
// 所以不会把空回答、失败冒充成功、无证据结论放过去。
export function audit(task, content, finish) {
  const text = String(content || "").trim();
  const dims = {
    goal: { ok: true, issues: [] },
    process: { ok: true, issues: [] },
    output: { ok: true, issues: [] },
  };
  const add = (dim, issue) => {
    dims[dim].ok = false;
    dims[dim].issues.push(issue);
  };

  if (!text) add("output", "空回答");
  if (task && task.steps >= task.maxSteps && finish !== "stop") add("process", "步数用尽");
  // 只看还没被同一调用成功结果覆盖的失败；失败一次后重试成功不算过程违规。
  if (task && task.failureBy && task.failureBy.size > 0) add("process", "有工具失败");
  if (task && task.mode !== "chat" && task.steps > 0 && task.okCalls === 0) {
    add("goal", "没有工具证据，回答可能只凭印象");
  }
  if (task && task.mode === "research" && text.length < 80) add("output", "调研类回答过短");
  // 围栏按开/闭配对算，不数行首总个数：模型写“markdown 教学”时，代码块里
  // 内层那行行首围栏也会被数进去，奇数就误报。外层比内层长（4 > 3）时配对正确。
  const fence = /^[ \t]*(```+)/gm;
  let openLen = 0;
  for (const m of text.matchAll(fence)) {
    if (!openLen) openLen = m[1].length;
    else if (m[1].length >= openLen) openLen = 0;
  }
  if (openLen) add("output", "代码块没闭合");
  // 被 maxTokens 截断时用户看到半截话，必须明说。
  if (finish === "length") add("output", "回答被截断，没说完");

  const issues = Object.values(dims).flatMap((dim) => dim.issues);
  const score = Math.max(0, 100 - dims.goal.issues.length * 25
    - dims.process.issues.length * 20 - dims.output.issues.length * 15);
  return { ok: issues.length === 0, issues, score, dims };
}

export function caseOf(task, result) {
  return {
    goal: task.goal,
    mode: task.mode,
    route: task.route,
    steps: task.steps,
    calls: task.calls,
    failures: task.failures,
    rollbacks: task.rollbacks,
    cached: task.cached,
    audit: result ? { ok: result.ok, score: result.score, issues: result.issues } : null,
    reflections: task.reflections.slice(-4),
  };
}

function reflectStats(task) {
  const stats = { total: task.reflections.length, light: 0, medium: 0, heavy: 0 };
  for (const row of task.reflections) {
    if (row.level >= 3) stats.heavy += 1;
    else if (row.level === 2) stats.medium += 1;
    else if (row.level === 1) stats.light += 1;
  }
  return stats;
}

export function report(task, result) {
  return {
    mode: task.mode,
    maxSteps: task.maxSteps,
    steps: task.steps,
    calls: task.calls,
    okCalls: task.okCalls,
    failures: task.failures,
    cached: task.cached,
    rollbacks: task.rollbacks,
    repeatStreak: task.repeatStreak,
    quietStreak: task.quietStreak,
    route: task.route,
    reflections: task.reflections,
    reflectStats: reflectStats(task),
    ms: Math.max(0, Date.now() - task.startedAt),
    audit: result || { ok: true, issues: [], score: 100, dims: null },
  };
}
