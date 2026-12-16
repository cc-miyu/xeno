import { defineService, fail, isMiyu } from "../../core/index.js";
import { coerce } from "../../lib/errors/index.js";
import { closeLive, liveControls } from "../../lib/index.js";
import manifest from "./service.json" with { type: "json" };
import contract from "./contracts.json" with { type: "json" };
import { checkArgs } from "../../lib/op-contract.js";

export { manifest };

export function create(ctx) {
  const store = ctx.port("store.config");
  const loop = ctx.port("agent.loop");
  const tabs = ctx.port("browser.tabs");
  const live = new Map();
  const controls = liveControls(live);
  let seq = 0;

  async function run(args, sink) {
    checkArgs("session.turn", contract, "run", [args, sink]);
    const a = args || {};
    const s = sink || {};
    const turnId = String(a.turnId || "") || ("t" + (++seq).toString(36));
    if (live.has(turnId)) throw fail("E_BUSY", { message: "这个 turnId 还在跑：" + turnId });
    const cfg = store.get();
    const turn = ctx.clock.turn({ turnMs: cfg.turnMs });
    // 纯聊天根本不需要 tabId；工具真要用时才查。这里不能把第一次查到的
    // tabId 缓存整轮：browser_tab switch / new_tab 之后，后续 read/click
    // 还按旧 tab 跑，会点错页。每次工具前重新取当前页，代价只是一次 IPC。
    // 取不到页时必须抛 E_PAGE_GONE；返回 0 会被下游当成“未指定”并落到当前页。
    const tabId = async () => {
      const t = await tabs.current();
      const id = Number(t && t.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw fail("E_PAGE_GONE", { message: "没有可用的活动标签页，拒绝把页工具落到当前页" });
      }
      return id;
    };
    live.set(turnId, turn);
    try {
      // 流式 delta 是热路径：直接调用 sink，不再为每个 chunk 走 rest 数组 + 二次类型判断。
      const onDelta = typeof s.delta === "function" ? s.delta : null;
      const onThink = typeof s.think === "function" ? s.think : null;
      const onReset = typeof s.reset === "function" ? s.reset : null;
      const onSwitch = typeof s.switch === "function" ? s.switch : null;
      const onTool = typeof s.tool === "function" ? s.tool : null;
      const onToolResult = typeof s.toolResult === "function" ? s.toolResult : null;
      const got = await loop.talk(turnId, String(a.text || ""), turn, {
        model: a.model || "",
        history: a.history || [],
        tabId,
        onDelta: onDelta ? (t) => onDelta(turnId, t) : undefined,
        onThink: onThink ? (t) => onThink(turnId, t) : undefined,
        onReset: onReset ? (text, all, meta) => onReset(turnId, text, all, meta) : undefined,
        onSwitch: onSwitch ? (meta) => onSwitch(turnId, meta) : undefined,
        onTool: onTool ? (c) => onTool(turnId, c) : undefined,
        onToolResult: onToolResult ? (c) => onToolResult(turnId, c) : undefined,
      });
      if (typeof s.done === "function") s.done(turnId, got);
      return Object.assign({ turnId }, got);
    } catch (e) {
      const err = isMiyu(e) ? e : coerce(e);
      if (typeof s.fail === "function") s.fail(turnId, err);
      throw err;
    } finally {
      closeLive(live, turnId, turn);
    }
  }

  function close() { controls.stopAll(); }

  return defineService({ run, stop: controls.stop, stopAll: controls.stopAll, close, live: () => Array.from(live.keys()) }, {
    dispose: () => controls.stopAll(),
    health: () => ({ ok: true, live: live.size }),
  });
}
