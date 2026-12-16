import { isMiyu } from "../../../../core/index.js";
import { coerce, presentText } from "../../../../lib/errors/index.js";

// 单个工具调用：预算、缓存、失败计数、失败回滚都在这里收口。
export function createRunTool({ executor, controlApi, task, turnId, turn, o, emitTool, tabFor, isTabTool, funnel, at }) {
  const { f } = funnel;

  return async function runTool(callId, name, args, ctx) {
    f.tools += 1;
    if (!f.firstToolMs) f.firstToolMs = at();
    const tabBound = isTabTool(name);
    // 先解析页，再进缓存/在途表；执行器拿到的也是同一个数值，不能二次取页。
    const tabId = await tabFor(name, ctx && ctx.tabId);
    const gate = controlApi.beginCall(task, name, args, Date.now(), tabBound ? tabId : undefined);
    if (gate.blocked) {
      const refl = controlApi.reflectNode(task, "tool", { repeat: gate.repeat }, Date.now());
      controlApi.recordReflection(task, refl, Date.now());
      const said = "【" + name + " 未执行】" + gate.why + (refl.note ? "\n" + refl.note : "");
      f.lastToolMs = at();
      emitTool(o.onToolResult, { id: callId, name, ok: false, text: said, meta: null });
      return { payload: said, text: said, ok: false, fp: gate.fp };
    }
    if (gate.cached !== undefined) {
      const said = "【" + name + " 复用】\n" + (gate.cached || "（上次没有文本结果）");
      f.lastToolMs = at();
      emitTool(o.onToolResult, { id: callId, name, ok: true, text: gate.cached || "", meta: { cached: true } });
      return { payload: said, text: gate.cached || "", ok: true, fp: gate.fp, cached: true };
    }
    if (gate.inflight) {
      const shared = await gate.inflight;
      f.lastToolMs = at();
      emitTool(o.onToolResult, { id: callId, name, ok: shared.ok, text: shared.text || "", meta: shared.meta || null });
      return shared;
    }
    const p = (async () => {
      try {
        const got = await executor.run(name, args, {
          turnId, turn, tabId, activeId: tabBound ? tabId : ctx.activeId, onCall: o.onCall,
          task,
          trace: {
            mode: task.mode,
            step: task.steps,
            selected: name,
            candidate: task.allowed.includes(name),
            strict: !!task.strict,
            allowed: task.allowed.slice(),
            commands: task.route.commands.slice(),
            repeat: gate.repeat,
          },
        });
        const text = String((got && got.text) || "");
        controlApi.acceptCall(task, gate.fp, name, text);
        const refl = controlApi.reflectNode(task, "tool", { repeat: gate.repeat }, Date.now());
        controlApi.recordReflection(task, refl, Date.now());
        const payload = "【" + name + "】\n" + text
          + (got && got.hasMore ? "\n（还有，cursor=" + got.cursor + "，要看接着读）" : "")
          + (refl.note ? "\n" + refl.note : "");
        f.lastToolMs = at();
        emitTool(o.onToolResult, { id: callId, name, ok: true, text, meta: got.meta || null });
        return { payload, text, ok: true, fp: gate.fp, meta: got.meta || null };
      } catch (e) {
        const err = isMiyu(e) ? e : coerce(e, "E_TOOL_FAIL");
        const text = presentText(err);
        controlApi.failCall(task, gate.fp, name);
        const refl = controlApi.reflectNode(task, "tool", { repeat: gate.repeat }, Date.now());
        controlApi.recordReflection(task, refl, Date.now());
        const payload = "【" + name + " 失败】" + text + (refl.note ? "\n" + refl.note : "");
        f.lastToolMs = at();
        emitTool(o.onToolResult, { id: callId, name, ok: false, text, meta: null });
        return { payload, text, ok: false, fp: gate.fp };
      }
    })();
    if (gate.cacheable) task.inflight.set(gate.fp, p);
    return await p;
  };
}
