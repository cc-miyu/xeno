import * as control from "../control.js";

// 组装本轮消息：system/tools 前缀保持不变，工具目录只放用户消息尾部。
export function buildMessages({ sys, history, userText, registry, compact }) {
  const msgs = [{ role: "system", content: sys }];
  const hist = control.historyPlan(history);
  msgs.push(...hist.messages);
  // 全量工具说明一次给全。以前按“本轮候选”裁剪到 4–6 个，
  // 猜漏一个模型就调不到；现在让模型自己按页面情况选。
  const doc = !compact && registry && typeof registry.candidateDoc === "function"
    ? registry.candidateDoc(registry.ALL_VERBS || [], 18)
    : "";
  const userContent = (hist.memo ? hist.memo + "\n\n" : "") + userText
    + (doc ? "\n\n" + doc : "");
  msgs.push({ role: "user", content: userContent });
  return { msgs, hist };
}