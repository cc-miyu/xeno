import * as ctl from "../src/services/agent.loop/impl/control.js";

// 回归：页面层回执里的“变化 / 未检出”要真的进入无进展判定。
// 以前重复只看紧邻一次调用的参数指纹：点→read→点→read 或每次换个候选，
// 计数都被清零，原地打转在预算里不被看见。

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};
const QUIET = (n) => '点了 "条目 ' + n + '"\n【变化】观察窗 290ms 内未检出（DOM 节点/属性/文本 + 输入框取值 + URL + 标题）'
  + '\n（这是观测事实，不是页面状态断言）';
const CHANGED = (n) => '点了 "条目 ' + n + '"\n【变化】URL → https://e.test/v/' + n;
const READ = '1. a "条目 1"\n2. a "条目 2"\n正文…';

// 1. 回执解析：只有带「【变化】」的回执才参与；未检出是 quiet，其它是 change
ok("有变化回执 → change", ctl.progressOf(CHANGED(1)), "");
ok("未检出回执 → quiet", ctl.progressOf(QUIET(1)) === "quiet", "");
ok("read 正文（无【变化】）不参与", ctl.progressOf(READ) === "", "");

const fresh = () => ctl.createTask("打开第一条视频", ctl.routeOf(true, "act"), Date.now());
const call = (task, name, args, text) => {
  const g = ctl.beginCall(task, name, args, Date.now(), 1);
  if (g.blocked || g.cached !== undefined) return { g, refl: null };
  ctl.acceptCall(task, g.fp, name, text);
  const refl = ctl.reflectNode(task, "tool", { repeat: g.repeat }, Date.now());
  ctl.recordReflection(task, refl, Date.now());
  return { g, refl };
};

// 2. 现场复现 A：点 → read → 点 → read → 点，页面一次都没变
{
  const task = fresh();
  call(task, "browser_click", { idx: 1 }, QUIET(1));
  call(task, "browser_read", { compact: true }, READ);
  const r2 = call(task, "browser_click", { idx: 1 }, QUIET(1));
  call(task, "browser_read", { compact: true }, READ);
  const r3 = call(task, "browser_click", { idx: 1 }, QUIET(1));
  ok("交替 read 不再清零 quietStreak", task.quietStreak === 3, "quietStreak=" + task.quietStreak);
  ok("第二次无变化动作即出 level 3 反思", r2.refl && r2.refl.level === 3, JSON.stringify(r2.refl && r2.refl.issues));
  ok("反思写明页面没有变化", r2.refl.issues.some((x) => /页面没有变化/.test(x.text)), JSON.stringify(r2.refl.issues));
  ok("第三次仍是 level 3", r3.refl.level === 3, "");
}

// 3. 现场复现 B：每次换一个候选点，页面一次都没变
{
  const task = fresh();
  let last = null;
  for (let i = 1; i <= 4; i += 1) last = call(task, "browser_click", { idx: i }, QUIET(i));
  ok("换参数也能累计 quietStreak", task.quietStreak === 4, "quietStreak=" + task.quietStreak);
  ok("换参数原地打转给出 level 3", last.refl.level === 3, "level=" + last.refl.level);
}

// 4. 页面真的变了要清零，不能被前面的静默连累
{
  const task = fresh();
  call(task, "browser_click", { idx: 1 }, QUIET(1));
  call(task, "browser_click", { idx: 2 }, CHANGED(2));
  ok("有变化回执清零 quietStreak", task.quietStreak === 0, "quietStreak=" + task.quietStreak);
  const r = call(task, "browser_click", { idx: 3 }, CHANGED(3));
  ok("正常推进不报无进展", r.refl.level === 0, JSON.stringify(r.refl.issues));
}

// 5. 回滚：连续两次无变化 → 回滚到稳定点，且只回滚一次
{
  const task = fresh();
  const msgs = [{ role: "user", content: "打开第一条视频" }];
  task.checkpoint = msgs.slice();
  call(task, "browser_click", { idx: 1 }, QUIET(1));
  msgs.push({ role: "tool", content: QUIET(1) });
  ok("一次无变化还不回滚", ctl.rollback(task, msgs) === false, "");
  call(task, "browser_click", { idx: 2 }, QUIET(2));
  msgs.push({ role: "tool", content: QUIET(2) });
  ok("两次无变化触发回滚", ctl.rollback(task, msgs) === true, "");
  ok("回滚后消息回到稳定点", msgs.length === 1, "len=" + msgs.length);
  ok("回滚后 quietStreak 清零", task.quietStreak === 0, "quietStreak=" + task.quietStreak);
  ok("同一轮只回滚一次", task.rollbacks === 1, "");
}

// 6. 原有失败路径不变：连续两次失败仍触发回滚
{
  const task = fresh();
  const msgs = [{ role: "user", content: "x" }];
  task.checkpoint = msgs.slice();
  const g = ctl.beginCall(task, "browser_click", { idx: 1 }, Date.now(), 1);
  ctl.failCall(task, g.fp, "browser_click");
  ctl.failCall(task, g.fp, "browser_click");
  ok("失败路径照旧回滚", ctl.rollback(task, msgs) === true, "failStreak=" + task.failStreak);
}

// 7. 原有同参数重复提示不变
{
  const task = fresh();
  call(task, "browser_click", { idx: 1 }, CHANGED(1));
  const r = call(task, "browser_click", { idx: 1 }, CHANGED(1));
  ok("同参数重复仍出 repeat 提示", r.refl.issues.some((x) => x.id === "repeat"), JSON.stringify(r.refl.issues));
}

console.log(bad ? "\n失败 " + bad + " 项" : "\n全过");
process.exit(bad ? 1 : 0);
