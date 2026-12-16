import { createCommands } from "./commands.js";
import { createControl } from "./control.js";
import { createData } from "./data.js";
import { createStorage } from "./storage.js";
import { createTabCore } from "./tab-core.js";
import { createPageTalk } from "./page-talk.js";

// tabs 只做装配：生命周期在 tab-core，命令门面在 commands，窗口控制在 control。
export function createTabs(api) {
  const b = api || (typeof browser !== "undefined" ? browser : null);
  const core = createTabCore(b);
  const talk = createPageTalk(core);
  // 下游（命令/窗口控制/存储）按名字取能力，不关心它来自生命周期还是对话层。
  const caps = { ...core, ...talk };
  const commands = createCommands(b, caps);
  return {
    current: core.current,
    ask: talk.ask,
    open: commands.open,
    tab: commands.tab,
    back: commands.back,
    html: commands.html,
    control: createControl(b, caps),
    storage: createStorage(b, caps),
    data: createData(b),
  };
}
