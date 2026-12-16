import { performance } from "node:perf_hooks";
import { commandRoute, allowedVerbs } from "../src/lib/intent/index.js";

// 本地命令选择热路径基准。只测“命令解析 + 候选收窄”，不含网络和模型。
const seeds = [
  "读一下这一页", "等页面加载完成", "点击第 3 个按钮", "在搜索框里输入芜湖天气",
  "按回车提交", "往下滚动两屏", "后退一页", "打开爱奇艺", "打开 example.com",
  "打开新标签并读取内容", "切换到第二个标签页", "关闭当前标签页", "打开标签页列表",
  "执行这段 JS", "把这个表格渲染成页面", "读取这个网址的内容", "搜索芜湖天气",
  "搜到第一条并读出来", "把页面上的链接都列出来", "看看 cookie", "复制这段文字",
  "看看下载记录", "双击这个按钮", "刷新当前标签页", "新建窗口",
  "不要打开新标签，直接读这页", "别点击，只读正文", "点击保存按钮",
];
const modes = ["inspect", "act", "research"];
const cases = [];
for (const mode of modes) for (let i = 0; i < seeds.length; i++) cases.push({ text: `${seeds[i]}（${mode}-${i}）`, mode });

function run(n) {
  const t0 = performance.now();
  let sink = 0;
  for (let i = 0; i < n; i++) {
    const c = cases[i % cases.length];
    const r = commandRoute(c.text, c.mode, 10);
    sink += allowedVerbs(r).length;
  }
  const ms = performance.now() - t0;
  return { ms, sink };
}

for (let i = 0; i < 2000; i++) commandRoute(cases[i % cases.length].text, cases[i % cases.length].mode, 10);
const rounds = [];
for (let k = 0; k < 5; k++) {
  const n = 50000;
  const r = run(n);
  rounds.push({ n, ms: +r.ms.toFixed(3), ns_per_call: +(r.ms * 1e6 / n).toFixed(1), calls_per_sec: Math.round(n / (r.ms / 1000)) });
}
const med = rounds.map((x) => x.ns_per_call).sort((a, b) => a - b)[Math.floor(rounds.length / 2)];
console.log(JSON.stringify({
  workload: cases.length,
  rounds,
  median_ns_per_call: med,
  note: "云主机 Node 本地热路径；不是 G3900/HD610 真机数据，也不含模型与网络",
}, null, 2));
