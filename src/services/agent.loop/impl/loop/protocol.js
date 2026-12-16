import * as control from "../control.js";

// 需要工具的一轮，模型却只给了一段“我做完了”的说明：这不是回答，是在演戏。
// 只纠正一次，第二次就让它过去——免费池模型纠不动的时候硬纠只会烧步数。
const NAG = "（这一轮没有任何浏览器动作被执行，你刚才说做过的全部不算。"
  + "现在只输出一行 miyu 命令，不要解释、不要总结、不要说自己完成了。）";

// 预算最后一格不再接命令：先把收尾权还给它，否则 8 步全烧在命令上，
// 用户看到的最后一句永远是“跑了 8 步还没收尾”这种废话。
export const WRAP = "（预算最后一步）别再输出任何 miyu 命令，也不要复述过程。"
  + "只用两句话回答：①做成了什么；②页面现在是什么状态。没做完就直说没做完。";
const ACT_WORD = /(加|填|点|读|滑|滚|打开|进去|购物车|输入|搜索|删除|提交)/;
const DONE_WORD = /(完成|成功|好了|搞定|已经|做完|处理完)/;

function looksClaimed(text) {
  const s = String(text || "");
  if (!s || /```/.test(s)) return false;
  return ACT_WORD.test(s) && DONE_WORD.test(s);
}

// 协议模式：模型回一行命令，执行后把结果作为内部工具消息回灌。
// 这里不直接调 scheduler/executor；执行通过 tool-runner 的 runTool。
export async function runProtocol({ useProtocol, final, content, lastText, intent, registry, step, msgs, task, o, emitTool, runTool }) {
  if (!useProtocol) return false;
  // 最后一步只收话：命令不再执行，把这一格完整留给结论。
  if (final) return false;
  const raw = content || lastText;
  const line = intent.commandOf(raw);
  if (!line) {
    const nags = Number(task && task.protocolNags) || 0;
    if (task && nags < 1 && !task.okCalls && looksClaimed(raw)) {
      task.protocolNags = nags + 1;
      msgs.push({ role: "assistant", content: String(raw || "").slice(0, 400) });
      msgs.push({ role: "user", content: NAG });
      return true;
    }
    return false;
  }
  const p = registry.normalizeCall("miyu", { cmd: line });
  let said;
  let got = null;
  if (p.error) {
    said = "命令没执行：" + p.error;
  } else {
    const cid = "proto-" + step + "-" + msgs.length;
    emitTool(o.onTool, { id: cid, name: p.name, args: p.args });
    got = await runTool(cid, p.name, p.args, { tabId: o.tabId });
    said = got.payload;
  }
  msgs.push({ role: "assistant", content: "（内部工具调用：" + line + "）" });
  msgs.push({ role: "user", content: "（内部工具结果）\n" + said });
  if (got && got.ok) control.checkpoint(task, msgs);
  else if (got && control.rollback(task, msgs)) {
    msgs.push({ role: "user", content: control.rollbackNote(task) });
  }
  return true;
}
