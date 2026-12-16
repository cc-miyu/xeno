export function createRunSpecs({ executor, controlApi, task, o, emitTool, runTool, resolveTabId }) {
  return async function runSpecs(specs, step, modeHint, toolForce, msgs, finishNow, toolParallel) {
    // 15.0：模型一次返回多件只读工具时，允许有界并行；写操作、浏览器动作、
    // 需要确认的工具仍按原顺序串行，绝不让两个点击抢同一页。
    const canParallel = specs.length > 1
      && specs.every((x) => !x.parseErr)
      && typeof executor.parallelSafe === "function"
      && specs.every((x) => executor.parallelSafe(x.nm));
    const runOne = async (x, sharedTabId) => {
      if (x.parseErr) {
        const gate = controlApi.beginCall(task, x.called, x.args, Date.now());
        if (!gate.blocked) controlApi.failCall(task, gate.fp, x.called);
        const said = "【" + x.called + " 没执行】" + x.parseErr;
        emitTool(o.onToolResult, { id: x.call.id, name: x.called, ok: false, text: said });
        return said;
      }
      emitTool(o.onTool, { id: x.call.id, name: x.nm, args: x.args });
      // 并行批共享一次解析结果；串行把来源原样给执行器，由它逐件解析。
      const tabId = sharedTabId !== undefined ? sharedTabId : o.tabId;
      const got = await runTool(x.call.id, x.nm, x.args, { tabId });
      return got.payload;
    };

    if (canParallel) {
      const out = await controlApi.executeSpecs(specs, {
        parallel: true,
        limit: Math.max(1, Math.min(4, Number(toolParallel) || 2)),
        runOne,
        resolveTabId,
      });
      if (controlApi.appendToolResults(msgs, specs, out, task, false)) return { rolled: true };
      controlApi.checkpoint(task, msgs);
      if (toolForce && modeHint === "act") {
        return { final: finishNow(out.filter(Boolean).join("\n") || "动作已执行") };
      }
      return { continue: true };
    }

    const said = [];
    const okBefore = task.okCalls;
    let rolled = false;
    await controlApi.executeSpecs(specs, {
      parallel: false,
      runOne,
      onResult: (payload, i) => {
        const x = specs[i];
        // 所有结果都进最终正文，包括坏 JSON 的“没执行”和非 parseErr 的失败。
        // 只有真的成功过一次，才允许把 force/act 的短回执叫“动作已执行”。
        said.push(payload);
        rolled = controlApi.appendToolResults(msgs, [x], [payload], task, true);
        return rolled;
      },
    });
    if (rolled) return { rolled: true };
    controlApi.checkpoint(task, msgs);
    if (toolForce && modeHint === "act") {
      const ok = task.okCalls > okBefore;
      return { final: finishNow(said.join("\n") || (ok ? "动作已执行" : "动作没有执行")) };
    }
    return { continue: true };
  };
}
