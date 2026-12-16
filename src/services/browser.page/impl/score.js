// 判断网络：多个维度对同一批候选**同时**求值，汇总成分数，再由分数决定选谁。
//
// 这里没有主程序——没有"先试完全一致，不行再试前缀"。所有候选的所有维度都算完才比。
// 差别在于：串行短路只知道"命中了"，不知道"有几个候选、各自多像"；全量打分能说出
// "第 2 名只比第 1 名低 0.3"，于是可以选择不赌。点错按钮就发生在那一次赌上。
//
// 打乱维度顺序结果逐位相同（正交）；某一维出错只影响那一列（隔离）。
// 权重是手写先验——判断的权重是领域知识，不是待学习参数。

// 名字归一：折叠空白 + 小写。所有"按名字找元素"的唯一比较口径。
// 放在这里而不是各处各写一遍——双口径就是两处对同一个元素给出不同名字的开始。
export const norm = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().toLowerCase();

const round1 = (v) => Math.round(v * 10) / 10;
const wordsOf = (want) => want.split(" ").filter(Boolean);

// 判断单元表：每一行是一个**独立**的"像不像"，只回答自己的问题，不看别人。
//   · 加一种像法 = 加一行，不改任何分支（这是"加场景不改代码"的具体形状）。
//   · 每行都跑，不短路——短路会让"第 2 名多像"永远算不出来。
//   · 每行自己给依据（why），所以结论永远说得出凭什么。
// 这是这个模块被称为"网络"的唯一理由：并行的、互不干扰的、各自出依据的单元，
// 汇总成一个可以拒绝回答的分数。
export const SIGNALS = [
  { id: "exact", w: 5, why: "完全一致", test: (name, want) => name === want },
  { id: "prefix", w: 3, why: "前缀", test: (name, want) => name !== want && name.startsWith(want) },
  { id: "part", w: 2, why: "包含", test: (name, want) => !name.startsWith(want) && name.includes(want) },
  // 多词描述：所有词都命中才算。单字匹配在这里不算数，否则"提交"会命中一切带"提"的。
  { id: "words", w: 2, why: "词全中", test: (name, want) => { const ws = wordsOf(want); return ws.length > 1 && ws.every((x) => name.includes(x)); } },
  // 长度比：描述越长、名字越短，越可能是专指。连续量，不是布尔。
  { id: "ratio", w: 1.2, why: "长度接近", test: (name, want) => want.length / Math.max(1, name.length) >= 0.8, scale: (name, want) => want.length / Math.max(1, name.length) },
];

// 兼容旧引用：权重从表里读，不再是另一份手抄的数字。
export const WEIGHTS = Object.freeze(SIGNALS.reduce((m, s) => { m[s.id] = s.w; return m; }, {}));

// 三段决策的两个门限。都是分差，不是相似度百分比，便于对着日志调。
export const MIN_SCORE = 2;  // 低于这个等于没匹配上
export const MIN_GAP = 1.5;  // 第 1 名和第 2 名差不到这么多，就算歧义
// 分差小于这个，算"模糊命中"（确信度低但仍给结论）：回执要把它写出来，
// 让人知道这次是擦边过的，而不是二值地说"命中了"。
export const FUZZY_GAP = 3;

// 一个候选的全部维度，一次算完。返回 { score, why }，why 就是"凭什么"。
export function scoreName(name, want) {
  if (!name) return { score: 0, why: [] };
  let score = 0;
  const why = [];
  for (let i = 0; i < SIGNALS.length; i += 1) {
    const s = SIGNALS[i];
    if (!s.test(name, want)) continue;
    // scale 存在的行是连续量：分 = 系数 × 权重，不是"命中就给满分"。
    score += s.scale ? s.scale(name, want) * s.w : s.w;
    why.push(s.why);
  }
  return { score: round1(score), why };
}

// 对一批候选全量求值，按分数降序。不短路、不提前返回。
// 同分时短名字优先：名字越短，描述占的比重越大，越可能是专指。
export function rank(rows, want) {
  const out = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const got = scoreName(row.name, want);
    out.push({ el: row.el, name: row.name, score: got.score, why: got.why });
  }
  out.sort((a, b) => b.score - a.score || a.name.length - b.name.length);
  return out;
}

// 三段决策：确定 / 歧义 / 没找到。第三段是这套东西唯一真正新增的能力——
// 原来只有"命中"和"没找到"，中间那段不存在，于是只能赌第一个。
//
// confidence 是第四种输出：结论给了，但告诉你是"确定"还是"模糊"。
// 二值结论会让人以为擦边命中和完全一致一样可靠，而点错按钮恰好发生在擦边上。
//
// count 只数"达到门限的"，不数整池：池子里每个元素都会有分（文字为 0 分），
// 拿整池数量当"命中几个"会让回执说"命中 160 个"，比不说更糟。
export function decide(rows) {
  const top = rows[0];
  if (!top || top.score < MIN_SCORE) return { kind: "none", rows, confidence: "none" };
  const next = rows[1];
  const gap = next ? round1(top.score - next.score) : Infinity;
  if (next && gap < MIN_GAP) {
    return { kind: "ambiguous", rows: rows.filter((r) => top.score - r.score < MIN_GAP).slice(0, 5), gap, confidence: "none" };
  }
  return {
    kind: "hit",
    row: top,
    gap,
    confidence: gap >= FUZZY_GAP ? "sure" : "fuzzy",
    count: rows.filter((r) => r.score >= MIN_SCORE).length,
  };
}