import * as core from "../../core/index.js";
import { createCoalescer } from "../../lib/index.js";
import { setConfirmBus, dropBus } from "../background-helpers.js";
import { registerState } from "./handlers-state.js";
import { registerChat } from "./handlers-chat.js";
import { registerMisc } from "./handlers-misc.js";

export function createAttach(ctx, rawPort) {
  const gen = ctx.nextGen();
  const port = {
    send: (m) => rawPort.postMessage(m),
    listen: (fn) => {
      const h = (m) => fn(m);
      rawPort.onMessage.addListener(h);
      return () => rawPort.onMessage.removeListener(h);
    },
  };
  const bus = core.createServerBus(port, { prefix: "p", log: ctx.log });
  setConfirmBus(bus);
  // 40ms 是门禁下限：再低会让侧栏每秒写 25 次以上 DOM，4GB 机器反而抖。
  const out = createCoalescer((topic, payload) => bus.emit(topic, payload), { ms: 40 });
  registerState({
    bus, host: ctx.host, ready: ctx.ready, getCfg: ctx.getCfg, saveCfg: ctx.saveCfg,
    syncOc: ctx.syncOc, getHealth: ctx.getHealth,
    resolveConfirm: ctx.resolveConfirm, rejectConfirms: ctx.rejectConfirms,
    isCurrent: () => gen === ctx.currentGen(),
  });
  registerChat({ bus, out, host: ctx.host, ready: ctx.ready });
  registerMisc({ bus, host: ctx.host, log: ctx.log });
  rawPort.onDisconnect.addListener(() => {
    // 确认框挂着的时候面板断了：先拒绝所有确认，别让执行器干等到 60 秒。
    dropBus(bus, "侧栏已经关了，确认取消");
    // 只有当前面板断开才停任务；旧面板晚到的 disconnect 不能杀掉新面板的会话。
    if (gen === ctx.currentGen()) {
      ctx.host.api("session.turn").stopAll();
      ctx.host.api("screen.vision").stopAll();
    }
    out.dispose();
    try { bus.dispose(); } catch (e) { ctx.log.warn("bus dispose failed", {}); }
  });
  return bus;
}
