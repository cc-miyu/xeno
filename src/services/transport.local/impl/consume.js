import { fail, safeCall } from "../../../core/index.js";

const MAX_CONTENT = 4 * 1024 * 1024;
const MAX_REASON = 2 * 1024 * 1024;

export function whyEmpty(acc) {
  const fin = String((acc && acc.finish) || "无");
  const think = (acc && acc.reasoning) || "";
  if (fin === "length") return "输出被 max_tokens 截断了（思考占 " + think.length + " 字，正文没轮到）。把上限改成 0（不限）";
  if (think) return "模型只给了思考、没给正文（finish=" + fin + "，思考 " + think.length + " 字）";
  return "模型返回了空正文（finish=" + fin + "）";
}

export async function consume(stream, hooks) {
  const h = hooks || {};
  // UI 回调是“旁路”，不能因为一个 detached DOM 的异常把整条流判成断线。
  const hook = (fn, a, b) => {
    if (typeof fn !== "function") return;
    safeCall(fn, a, b);
  };
  const acc = { content: "", reasoning: "", calls: [], finish: null, usage: null, ttft: 0, skipped: 0, frames: 0 };
  for await (const ev of stream) {
    if (ev.t === "ttft") {
      acc.ttft = ev.ms;
      // 首字计时必须在第一个 delta/think 到达时就停，不能等整条流结束。
      hook(h.onFirst, ev.ms);
    } else if (ev.t === "delta") {
      acc.frames += 1;
      acc.content += ev.text;
      if (acc.content.length > MAX_CONTENT) throw fail("E_STREAM_CUT", { message: "正文超过 4 MB，已经掐断", stage: "读流" });
      hook(h.onDelta, ev.text, acc.content);
    } else if (ev.t === "think") {
      acc.frames += 1;
      acc.reasoning += ev.text;
      if (acc.reasoning.length > MAX_REASON) throw fail("E_STREAM_CUT", { message: "思考超过 2 MB，已经掐断", stage: "读流" });
      hook(h.onThink, ev.text, acc.reasoning);
    } else if (ev.t === "usage") acc.usage = { in: ev.in, out: ev.out, cached: ev.cached || 0 };
    else if (ev.t === "done") acc.finish = ev.finish;
    else if (ev.t === "skip") acc.skipped += ev.count || 1;
    else if (ev.t === "tool") {
      acc.calls[ev.index] = { id: ev.id, name: ev.name, arguments: ev.args };
      hook(h.onTool, ev.index, acc.calls[ev.index]);
    } else if (ev.t === "error") {
      ev.err.partial = acc.content.trim();
      throw ev.err;
    }
  }
  return {
    content: acc.content.trim(),
    reasoning: acc.reasoning.trim(),
    tool_calls: acc.calls.filter(Boolean),
    finish: acc.finish,
    usage: acc.usage,
    ttft: acc.ttft,
    skipped: acc.skipped,
    frames: acc.frames,
  };
}
