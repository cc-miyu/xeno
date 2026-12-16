import { scoreName, rank, decide, WEIGHTS, MIN_SCORE, MIN_GAP } from "../src/services/browser.page/impl/score.js";

let bad = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { bad += 1; console.log("✗ " + name + "\n  得到 " + JSON.stringify(got) + "\n  期望 " + JSON.stringify(want)); }
  else console.log("✓ " + name);
};

// 1. 单点分数：完全一致必须显著高于前缀、前缀高于包含
const a = scoreName("提交", "提交");
const b = scoreName("提交订单", "提交");
const c = scoreName("顶部提交按钮", "提交");
console.log("分数：完全一致 " + a.score + " / 前缀 " + b.score + " / 包含 " + c.score);
if (!(a.score > b.score && b.score > c.score)) { bad += 1; console.log("✗ 单调性被破坏"); }
else console.log("✓ 单调性：完全一致 > 前缀 > 包含");

// 2. 无关名字接近 0
eq("无关名字低于门限", scoreName("退出登录", "提交").score < MIN_SCORE, true);

// 3. 三段决策
const mk = (pairs) => pairs.map(([n]) => ({ el: n, name: n }));
const hit = decide(rank(mk([["提交"], ["取消"], ["提交订单"]]), "提交"));
eq("唯一强命中 → hit", hit.kind, "hit");
eq("命中项是「提交」", hit.row.name, "提交");

const amb = decide(rank(mk([["提交订单"], ["提交评论"]]), "提交"));
eq("两个同强候选 → ambiguous", amb.kind, "ambiguous");
eq("歧义给出 2 个候选", amb.rows.length, 2);

const none = decide(rank(mk([["退出登录"], ["取消"]]), "提交"));
eq("全不匹配 → none", none.kind, "none");

// 4. 正交：打乱候选顺序，决策结果不变
const base = [["提交订单"], ["提交"], ["取消"], ["清空提交记录"]];
const d1 = decide(rank(mk(base), "提交"));
const d2 = decide(rank(mk([...base].reverse()), "提交"));
eq("打乱顺序同结论", [d1.kind, d1.row && d1.row.name], [d2.kind, d2.row && d2.row.name]);

// 5. 隔离：一个候选名字为 null 不污染其它
const withNull = decide(rank([{ el: "x", name: null }, { el: "y", name: "提交" }], "提交"));
eq("空名字不污染", withNull.kind, "hit");
eq("空名字候选被跳过", withNull.row.name, "提交");

// 6. 分差恰好在门限上：gap === MIN_GAP 算确定，小于才算歧义
const gapOk = decide(rank(mk([["abc"], ["abcde"]]), "abc"));
console.log("「abc」vs「abcde」分差 " + gapOk.gap + "（门限 " + MIN_GAP + "）→ " + gapOk.kind);
eq("门限边界不误判歧义", gapOk.kind, "hit");

console.log(bad ? "\n" + bad + " 项不过" : "\n全过");
process.exit(bad ? 1 : 0);
