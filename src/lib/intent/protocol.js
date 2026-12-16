export function commandOf(text) {
  let raw = String(text || "").trim();
  if (!raw) return "";
  // 免费池里的模型常把协议行包成 Markdown；只剥一层代码围栏/反引号。
  const fence = raw.match(/^```[a-zA-Z0-9_-]*\s*([\s\S]*?)\s*```$/);
  if (fence) raw = fence[1].trim();
  else if (raw.startsWith("`") && raw.endsWith("`")) raw = raw.slice(1, -1).trim();
  if (!raw) return "";
  const one = raw.match(/^miyu(?:-sidebar)?\s+([^\n]+)$/i);
  if (one) return one[1].trim();
  // 整段还剩围栏，说明命令是示例不是动作，不认。
  if (raw.indexOf("```") >= 0) return "";
  // 先铺垫一句再给命令是免费池模型的常态：只认整段最后一行。
  // 认整段而不是认任意一行，是为了不让“命令 + 后续解释”这种半截输出
  // 把动作执行完又当成回答结束。
  const lines = raw.split("\n").map((s) => s.trim()).filter(Boolean);
  const last = lines[lines.length - 1] || "";
  const m = last.match(/^miyu(?:-sidebar)?\s+([^\n]+)$/i);
  return m ? m[1].trim() : "";
}
