// 纯调度层延迟基准：假网关按模型给固定首字时间，量“第一个正文 delta”多久到。
// 这不是上游模型/网络的真实延迟，只比较对冲策略本身。
import { createScheduler } from "../src/services/agent.scheduler/index.js";
import { createClock } from "../src/core/index.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(name, primaryMs, backupMs, race) {
  const clock = createClock();
  const calls = [];
  let aborted = 0;
  const gateway = {
    call: (model, req, hooks) => new Promise((resolve, reject) => {
      calls.push(model);
      const ms = model.startsWith("zen/") ? primaryMs : backupMs;
      let timer = 0;
      let settled = false;
      req.turn.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        if (!settled) { settled = true; aborted += 1; reject(Object.assign(new Error("掐了"), { code: "E_CANCEL" })); }
      }, { once: true });
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        hooks.onDelta("字", "字");
        resolve({ content: "字", reasoning: "", tool_calls: [], ttft: ms, ms, finish: "stop" });
      }, ms);
    }),
  };
  const scheduler = createScheduler({ gateway, clock, log: { warn() {} } });
  const t0 = performance.now();
  let first = 0;
  const got = await scheduler.call(["zen/big-pickle", "zhipu/glm-4-flash"], { messages: [] }, {
    onDelta: () => { if (!first) first = performance.now() - t0; },
  }, { lanes: 2, race: !!race });
  console.log(JSON.stringify({
    name, race: !!race, firstDeltaMs: Math.round(first), totalMs: Math.round(performance.now() - t0),
    model: got.model, calls: calls.length, activePeak: got.meta.activePeak, hedged: got.meta.hedged, aborted,
  }));
}

await run("主 900 / 备 50，旧 1500ms 对冲", 900, 50, false);
await run("主 900 / 备 50，0ms 抢跑", 900, 50, true);
await run("主 300 / 备 900，0ms 抢跑", 300, 900, true);
await run("两条都 800，0ms 抢跑", 800, 800, true);
await sleep(0);
