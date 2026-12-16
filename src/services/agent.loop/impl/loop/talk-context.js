import { fail } from "../../../../core/index.js";
import * as control from "../control.js";
import { buildMessages } from "./prompt.js";
import { resolveTask } from "./route.js";
import { createStreamer } from "./stream.js";
import { createRunTool } from "./tool-call.js";
import { createRunSpecs } from "./tool-specs.js";

// 漏斗只记相对毫秒，不写 Date.now 的绝对墙钟，方便跨机器比较。
// 这不是遥测上报；只进本轮 meta，测试/真机 trace 可以自己取走。
function createFunnel(t0, task) {
  const f = { firstDeltaMs: 0, firstTokenMs: 0, firstToolMs: 0, lastToolMs: 0, tools: 0 };
  const at = () => Math.max(0, Date.now() - t0);
  const funnelOf = () => ({
    startMs: 0,
    firstDeltaMs: f.firstDeltaMs,
    firstTokenMs: f.firstTokenMs || f.firstDeltaMs,
    firstToolMs: f.firstToolMs,
    lastToolMs: f.lastToolMs,
    tools: f.tools,
    steps: task.steps,
    doneMs: at(),
  });
  return { f, at, funnelOf };
}

// 工具执行只留一个出口：预算、缓存、失败计数、失败回滚都在这里收口。
function createToolRunner(deps) {
  const resolveTabId = async () => (typeof deps.o.tabId === "function" ? await deps.o.tabId() : deps.o.tabId);
  const runTool = createRunTool(Object.assign({}, deps, { controlApi: deps.control }));
  const runSpecs = createRunSpecs({
    executor: deps.executor, controlApi: deps.control, task: deps.task, o: deps.o,
    emitTool: deps.emitTool, runTool, resolveTabId,
  });
  return { runTool, runSpecs, resolveTabId };
}

// 一轮对话的上下文：模式、模型、消息、漏斗和工具执行器，都在这里一次装配。
export function createPrepareTurn({ getCfg, catalog, prepare, registry, intent, scheduler, executor }) {
  return function prepareTurn(userText, runtime) {
    const rt = runtime || {};
    const { turnId, turn, o, emitTool, tabFor, isTabTool } = rt;
    const cfg = getCfg();
    const { needTools, modeHint, task } = resolveTask(userText, cfg, registry);
    let modelId = o.model || catalog.pick(cfg, needTools);
    if (!modelId && !o.model) modelId = catalog.pick(cfg, false);
    if (!modelId) throw fail("E_NO_KEY", { message: "模型池里没有一个能用的：去设置里勾一个，或者填钥匙" });
    const prep = prepare(cfg, modelId, needTools);
    const { withTools, useProtocol, sys, mode, compact, toolForce } = prep;
    const lanes = Math.max(1, Math.min(4, Number(cfg.candidates) || 1));
    const candidates = lanes > 1 ? catalog.candidateSet(cfg, mode, modelId, lanes) : [modelId];
    const { msgs, hist } = buildMessages({ sys, history: o.history, userText, registry, compact });
    control.checkpoint(task, msgs);
    const t0 = Date.now();
    const funnel = createFunnel(t0, task);
    const perf = catalog.perfOf(modelId, cfg);
    const firstByteMs = perf.n
      ? Math.max(2000, Math.min(Number(cfg.firstByteMs) || 10000, Math.round(perf.ttft * 2 + 300)))
      : Number(cfg.firstByteMs) || 10000;
    const toolRunner = createToolRunner({
      executor, control, task, turnId, turn, o, emitTool, tabFor, isTabTool, funnel, at: funnel.at,
    });
    const streamStep = createStreamer({ scheduler, catalog, cfg, o, funnel });
    return { cfg, task, modelId, prep, withTools, useProtocol, sys, mode, compact, toolForce, lanes, candidates, msgs, hist, t0, funnel, firstByteMs, toolRunner, streamStep, modeHint, intent, registry, emitTool };
  };
}
