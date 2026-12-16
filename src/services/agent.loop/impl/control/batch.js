import { rollbackNote } from "./reflect.js";
import { rollback } from "./task.js";

// 流式汇总给的是扁平 {name,arguments}；非流 JSON 的原始 OpenAI 形状
// 是 {function:{name,arguments}}。两条都认，别让 function.name 丢成空名。
function oaiCalls(raw, step) {
  return raw.map((c, i) => {
    const f = c.function || {};
    return {
      id: c.id || ("call_" + (step + 1) + "_" + (i + 1)),
      type: "function",
      function: { name: c.name || f.name || "", arguments: c.arguments || f.arguments || "{}" },
    };
  });
}

export function parseToolSpecs(raw, step, registry) {
  const calls = oaiCalls(raw, step);
  const specs = calls.map((call) => {
    const called = call.function.name;
    let args = {};
    let parseErr = "";
    try {
      args = JSON.parse(call.function.arguments || "{}");
    } catch (e) {
      parseErr = String((e && e.message) || e);
    }
    let nm = called;
    if (!parseErr) {
      const p = registry.normalizeCall(called, args);
      if (p.error) parseErr = p.error;
      else { nm = p.name; args = p.args; }
    }
    return { call, called, nm, args, parseErr };
  });
  return specs;
}

// 批处理只负责并发；结果回灌、失败回滚和 checkpoint 都从这里收口。
export async function executeSpecs(specs, opt) {
  const { parallel, limit, runOne, resolveTabId, onResult } = opt;
  const out = new Array(specs.length);
  if (!parallel) {
    for (let i = 0; i < specs.length; i += 1) {
      out[i] = await runOne(specs[i]);
      if (onResult && onResult(out[i], i)) break;
    }
    return out;
  }
  const batchTabId = typeof resolveTabId === "function" ? await resolveTabId() : 0;
  let next = 0;
  const worker = async () => {
    while (next < specs.length) {
      const i = next; next += 1;
      out[i] = await runOne(specs[i], batchTabId);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, specs.length) }, worker));
  return out;
}

// serial：逐件 push 后立即看回滚；parallel：全部 push 后统一看一次回滚。
export function appendToolResults(msgs, specs, values, task, stopOnRollback) {
  let rolled = false;
  for (let i = 0; i < specs.length; i += 1) {
    const x = specs[i];
    const payload = values[i];
    msgs.push({ role: "tool", tool_call_id: x.call.id, content: payload });
    if (stopOnRollback && rollback(task, msgs)) {
      msgs.push({ role: "user", content: rollbackNote(task) });
      rolled = true;
      break;
    }
  }
  if (!stopOnRollback && rollback(task, msgs)) {
    msgs.push({ role: "user", content: rollbackNote(task) });
    rolled = true;
  }
  return rolled;
}
