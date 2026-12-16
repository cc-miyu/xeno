// 控制面微基准：只量本地确定性函数，不碰网络、不调模型。
// 这不是端到端 TTFT，也不是浏览器真机 CPU；它只回答“新增的候选/反思会不会拖慢主线程”。

import { commandRoute, routeHint } from "../src/lib/intent/index.js";
import * as control from "../src/services/agent.loop/impl/control.js";

const cases = [
  "点击第 3 个按钮",
  "打开这个链接并搜索里面的内容",
  "把这三个页面整理成对比报告",
  "读一下这一页",
  "今天天气",
];

const N = Number(process.env.MIYU_BENCH_N || 200000);

function time(fn) {
  for (let i = 0; i < 1000; i += 1) fn(i);
  const t = process.hrtime.bigint();
  for (let i = 0; i < N; i += 1) fn(i);
  return Number(process.hrtime.bigint() - t) / 1e6;
}

const routeMs = time((i) => commandRoute(cases[i % cases.length], "inspect", 10));
const task = control.createTask("看看这页", Object.assign({}, control.routeOf(true, "inspect"), {
  commands: ["read", "query", "click"],
}), 1000);
task.steps = 1;
const reflectMs = time(() => control.reflectNode(task, "tool", {}, 1000));
const hintChars = routeHint(commandRoute(cases[1], "act", 10)).length;

console.log(JSON.stringify({
  n: N,
  command_route_ms: Math.round(routeMs * 10) / 10,
  command_route_us: Math.round(routeMs * 1000 / N * 10) / 10,
  reflect_node_ms: Math.round(reflectMs * 10) / 10,
  reflect_node_us: Math.round(reflectMs * 1000 / N * 10) / 10,
  hint_chars: hintChars,
  note: "本地纯函数微基准；不是端到端首字，也不是 Firefox 真机 CPU",
}));
