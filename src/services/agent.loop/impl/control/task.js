export const MAX_STEPS = 12;

// act 从 8 提到 10：读页→填→点→回读确认本身要 4~5 步，免费模型平均还要重复 1~2 次，
// 8 步在真机上正好卡在“动作全做完、没格收尾”，只能吐一句“跑了 8 步还没收尾”。
const ROUTES = {
  chat: { maxSteps: 6, maxCalls: 12, maxMs: 90000 },
  inspect: { maxSteps: 6, maxCalls: 12, maxMs: 120000 },
  act: { maxSteps: 10, maxCalls: 20, maxMs: 180000 },
  research: { maxSteps: 12, maxCalls: 24, maxMs: 300000 },
};

// 同一供应商的两条候选共用一条上游队列，备用要等 1.5×p95 再起跑；
// 跨供应商各排各的队，0ms 并排抢首字，不放大任何一家的排队。
export function raceDelayOf(head, first, second) {
  const h = Number(head) || 0;
  if (h <= 0 || String(first || "").split("/")[0] !== String(second || "").split("/")[0]) return 0;
  return Math.min(250, Math.max(80, Math.round(h * 1.5)));
}

export function routeOf(needTools, mode) {
  if (!needTools) return { mode: "chat", ...ROUTES.chat };
  const m = ROUTES[mode] ? mode : "inspect";
  return { mode: m, ...ROUTES[m] };
}

export function createTask(goal, route, now) {
  const r = route || ROUTES.inspect;
  const commands = Array.isArray(r.commands) ? r.commands.slice(0, 24) : [];
  const allowed = Array.isArray(r.allowed) ? r.allowed.slice(0, 24) : [];
  return {
    goal: String(goal || "").slice(0, 2000),
    mode: r.mode,
    allowed,
    strict: !!r.strict,
    // auto 不再是“危险动作全放行”，只是允许工具自己声明的低风险确认走快路；
    // 现在没有任何工具声明 autoOk: true，所以 auto 下确认照弹。
    auto: r.auto !== false,
    route: { mode: r.mode, commands, allowed, why: String(r.why || "") },
    startedAt: Number(now) || 0,
    maxSteps: Math.max(1, Number(r.maxSteps) || ROUTES.inspect.maxSteps),
    maxCalls: Math.max(1, Number(r.maxCalls) || ROUTES.inspect.maxCalls),
    maxMs: Math.max(1000, Number(r.maxMs) || ROUTES.inspect.maxMs),
    steps: 0,
    calls: 0,
    okCalls: 0,
    failures: 0,
    cached: 0,
    rollbacks: 0,
    failureBy: new Map(),
    lastFail: "",
    failStreak: 0,
    lastFp: "",
    repeatStreak: 0,
    quietStreak: 0,
    reflections: [],
    cache: new Map(),
    inflight: new Map(),
    checkpoint: null,
  };
}

export function exhausted(task, now) {
  if (!task) return "";
  if (task.steps >= task.maxSteps) return "E_STEPS";
  if (task.calls >= task.maxCalls) return "E_CALLS";
  if (Number(now) - task.startedAt > task.maxMs) return "E_TIME";
  return "";
}

export function checkpoint(task, msgs) {
  if (!task || !Array.isArray(msgs)) return;
  // 只存数组本身；循环里只 push、不改旧消息对象，回滚时直接换回这段快照。
  task.checkpoint = msgs.slice();
}

export function rollback(task, msgs) {
  if (!task || !task.checkpoint || task.rollbacks >= 1) return false;
  // 连续失败，或连续几次动作页面都没有变化（quietStreak）：都算原地打转，回到稳定点。
  if (task.failStreak < 2 && (Number(task.quietStreak) || 0) < 2) return false;
  msgs.length = 0;
  for (const row of task.checkpoint) msgs.push(row);
  task.rollbacks += 1;
  task.failStreak = 0;
  task.lastFail = "";
  task.lastFp = "";
  task.repeatStreak = 0;
  task.quietStreak = 0;
  return true;
}

// 目标锚定只放在已有执行上下文后面，不改 system 前缀；每三步一次，
// 防止长任务被中间工具结果带偏，也不把同一句话每轮重复。
export function anchor(task) {
  if (!task || task.mode === "chat") return "";
  // 只锚定一次：每 3 步重复同一条，长任务里白烧 token。
  if (task.anchored || task.steps < 3) return "";
  task.anchored = true;
  return "（目标锚定）原始目标：" + task.goal
    + "\n现在只做能直接推进这个目标的下一步；不要新增无关动作。";
}
