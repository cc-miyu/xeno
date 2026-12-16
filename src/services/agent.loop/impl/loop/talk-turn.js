import { runProtocol, WRAP } from "./protocol.js";

export function createTurnRunner({ controlMod, log }) {
  return async function runTurn(t, turnId, turn, o, modeHint) {
    const {
      task, prep, candidates, lanes, msgs, hist, t0, funnel, firstByteMs,
      toolRunner, streamStep, sys,
    } = t;
    let modelId = t.modelId;
    let lastText = "";
    let lastThink = "";
    let ttft = 0;
    const finishNow = (content) => ({
      content,
      reasoning: lastThink,
      model: modelId,
      meta: { ttft, ms: Date.now() - t0, steps: task.steps, finish: "stop", control: controlMod.report(task, controlMod.audit(task, content, "stop")), funnel: funnel.funnelOf() },
    });

    // 有工具的一轮，最后一格不再接命令，先把它换成收尾：否则模型会把每一步都
    // 烧在命令上，收尾那一步永远不存在，用户只能拿到“跑了 N 步还没收尾”。
    const canWrap = (t.useProtocol || t.withTools) && task.maxSteps > 1;

    for (let step = 0; step < task.maxSteps; step += 1) {
      task.steps = step;
      if (controlMod.exhausted(task, Date.now())) break;
      const last = canWrap && step >= task.maxSteps - 1;
      if (last) msgs.push({ role: "user", content: WRAP });
      const anchored = controlMod.anchor(task);
      if (anchored) msgs.push({ role: "user", content: anchored });
      // 每个 step 是新的模型调用；上一 step 的流式正文不能混进本 step 的最终回答。
      lastText = "";
      lastThink = "";
      const { r, lastText: streamed, lastThink: thought } = await streamStep({
        msgs, tools: prep.tools, turn, candidates, lanes, modelId, modeHint, task, withTools: t.withTools,
        firstByteMs, cacheKey: prep.cacheKey,
      });
      lastText = streamed;
      lastThink = thought;
      task.steps = step + 1;
      if (!ttft && r.ttft) ttft = r.ttft;
      // 首字以实际 delta 到达为准；没有 delta 的短回复退回网关 ttft。
      if (!funnel.f.firstTokenMs) {
        funnel.f.firstTokenMs = funnel.f.firstDeltaMs || Math.max(0, Number(r.ttft) || 0) || funnel.at();
      }
      modelId = r.model || modelId;
      if (r.reasoning) lastThink = r.reasoning;

      if (await runProtocol({ useProtocol: t.useProtocol, final: last, content: r.content, lastText, intent: t.intent, registry: t.registry, step, msgs, task, o, emitTool: t.emitTool, runTool: toolRunner.runTool })) {
        continue;
      }

      // 工具协议模式下最后一格就算还把 tool_calls 吐出来了，也不执行：
      // 这一格只认结论，不让“再读一次”把收尾那步顶掉。
      if (last && r.tool_calls && r.tool_calls.length) {
        const names = r.tool_calls.map((c) => (c.function && c.function.name) || c.name).filter(Boolean).join("、");
        const did = task.okCalls ? "这一轮执行成功 " + task.okCalls + " 个动作" : "这一轮没执行成功任何动作";
        const out = (String(r.content || "").trim() || "（模型没给总结）")
          + "\n（预算用到最后一格。" + did + "；还想调 " + names + "，没再执行。）";
        return finishNow(out);
      }

      if (!r.tool_calls || !r.tool_calls.length) {
        let out = r.content || lastText;
        // 最后一格模型还是吐了命令：命令没执行，别把命令行原样当结论丢出去。
        if (last) {
          const cmd = t.intent.commandOf(out);
          if (cmd) out = "预算用到最后一格，最后一个动作是 `" + cmd + "`，没再往下走。";
        }
        const audit = controlMod.audit(task, out, r.finish);
        if (!audit.ok) log.warn("agent.control case", { turnId, ...controlMod.caseOf(task, audit) });
        return {
          content: out,
          reasoning: r.reasoning || lastThink,
          model: modelId,
          meta: {
            ttft, ms: r.ms || (Date.now() - t0), steps: task.steps, frames: (r.meta && r.meta.frames) || 0,
            finish: r.finish || null, usage: r.usage || null, emptyWhy: r.emptyWhy || "",
            switches: (r.meta && r.meta.switches) || 0,
            hedged: (r.meta && r.meta.hedged) || 0,
            activePeak: (r.meta && r.meta.activePeak) || 0,
            released: (r.meta && r.meta.released) || 0,
            headersMs: (r.meta && r.meta.headersMs) || 0,
            prefillMs: (r.meta && r.meta.prefillMs) || 0,
            ctx: { system: sys.length, history: hist.tailChars, memo: hist.memoChars, dropped: hist.dropped },
            control: controlMod.report(task, audit),
            funnel: funnel.funnelOf(),
          },
        };
      }

      const specs = controlMod.parseToolSpecs(r.tool_calls, step, t.registry);
      msgs.push({ role: "assistant", content: r.content || "", tool_calls: specs.map((x) => x.call) });
      const outcome = await toolRunner.runSpecs(specs, step, modeHint, t.toolForce, msgs, finishNow, t.cfg.toolParallel);
      if (outcome.final) return outcome.final;
      if (!outcome.rolled) continue;
    }

    task.steps = task.maxSteps;
    log.warn("loop exhausted", { turnId, model: modelId, mode: task.mode });
    const out = (lastText || "")
      + "\n（这个任务跑了 " + task.maxSteps + " 步还没收尾，先停下；要不要换个说法再来一次）";
    const audit = controlMod.audit(task, out, "error");
    return {
      content: out,
      reasoning: lastThink,
      model: modelId,
      meta: { ttft, ms: Date.now() - t0, steps: task.steps, control: controlMod.report(task, audit), funnel: funnel.funnelOf() },
    };
  };
}
