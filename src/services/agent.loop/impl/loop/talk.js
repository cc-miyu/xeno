import { fail } from "../../../../core/index.js";
import * as control from "../control.js";
import { makeEmitTool, makeTabFor } from "./helpers.js";
import { createLocalCommand } from "./local.js";
import { createPrepare, createWarmPlan } from "./prepare.js";
import { commandLineOf } from "./route.js";
import { createPrepareTurn } from "./talk-context.js";
import { createTurnRunner } from "./talk-turn.js";

export function createTalk(deps) {
  const { getCfg, executor, catalog, log, scheduler, registry, prompt, intent } = deps;
  if (!scheduler || !registry || !prompt || !intent) {
    throw fail("E_INTERNAL", { message: "agent.loop 少了通用接口依赖" });
  }
  const emitTool = makeEmitTool(registry);
  const { isTabTool, tabFor } = makeTabFor(registry);
  const prepare = createPrepare({ catalog, prompt, registry });
  const commandLine = (text) => commandLineOf(text, registry, intent);
  const warmPlan = createWarmPlan({ getCfg, catalog, intent, commandLine, prepare });
  const runLocalCommand = createLocalCommand({ registry, executor, tabFor, isTabTool, emitTool });
  const prepareTurn = createPrepareTurn({
    getCfg, catalog, prepare, registry, intent, scheduler, executor,
  });
  const runTurn = createTurnRunner({ controlMod: control, log });

  async function talk(turnId, userText, turn, opt) {
    const o = opt || {};
    const cfg = getCfg();
    // 显式 miyu、说死的单动作、直接工具命令都先走本地；认不出原样交给模型。
    if (cfg.localFast !== false) {
      const line = commandLine(userText);
      if (line) return runLocalCommand(turnId, line, turn, o);
    }
    const t = prepareTurn(userText, { turnId, turn, o, emitTool, tabFor, isTabTool });
    return runTurn(t, turnId, turn, o, t.modeHint);
  }

  return { talk, warmPlan };
}
