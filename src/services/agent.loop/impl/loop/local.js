import { isMiyu } from "../../../../core/index.js";
import { coerce, presentText } from "../../../../lib/errors/index.js";
import * as control from "../control.js";

// 本地命令的返回形状只留一处，success/error/invalid 都走它。
const localOut = (t0, content, finish, emptyWhy, task) => ({
  content, reasoning: "", model: "local",
  meta: { local: true, ttft: 0, ms: Date.now() - t0, steps: 0, finish, emptyWhy, control: task ? control.report(task, control.audit(task, content, finish)) : undefined },
});

export function createLocalCommand({ registry, executor, tabFor, isTabTool, emitTool }) {
  return async function runLocalCommand(turnId, line, turn, o) {
    const t0 = Date.now();
    const p = registry.normalizeCall("miyu", { cmd: line });
    if (p.error) return localOut(t0, "命令没执行：" + p.error, "stop", "");
    const task = control.createTask(line, control.routeOf(false, "chat"), Date.now());
    const tabId = await tabFor(p.name, o.tabId);
    const gate = control.beginCall(task, p.name, p.args, Date.now(), isTabTool(p.name) ? tabId : undefined);
    if (gate.blocked) return localOut(t0, "命令没执行：" + gate.why, "stop", "", task);
    const cid = "local-" + turnId;
    emitTool(o.onTool, { id: cid, name: p.name, args: p.args });
    try {
      const got = await executor.run(p.name, p.args, {
        turnId, turn, tabId, activeId: tabId, onCall: o.onCall,
      });
      let text = String((got && got.text) || "");
      if (got && got.hasMore) text += "\n（还有，cursor=" + got.cursor + "，要接着看就带上）";
      control.acceptCall(task, gate.fp, p.name, text);
      emitTool(o.onToolResult, { id: cid, name: p.name, ok: true, text });
      return localOut(t0, text, "stop", text ? "" : "本地命令执行完，但没有输出", task);
    } catch (e) {
      const err = isMiyu(e) ? e : coerce(e, "E_TOOL_FAIL");
      const text = "执行失败：" + presentText(err);
      control.failCall(task, gate.fp, p.name);
      emitTool(o.onToolResult, { id: cid, name: p.name, ok: false, text });
      return localOut(t0, text, "error", "", task);
    }
  };
}
