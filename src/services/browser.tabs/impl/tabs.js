import { createClock } from "../../../core/index.js";
import { createCommands } from "./commands.js";
import { createControl } from "./control.js";
import { createData } from "./data.js";
import { createStorage } from "./storage.js";
import { createTabCore } from "./tab-core.js";
import { createPageTalk } from "./page-talk.js";
import { createAskWithTabs } from "./click-tabs.js";

// tabs 只做装配：生命周期在 tab-core，命令门面在 commands，窗口控制在 control。
export function createTabs(api) {
  const b = api || (typeof browser !== "undefined" ? browser : null);
  const core = createTabCore(b);
  const talk = createPageTalk(core);
  // 点击类动作要观察新标签页：target=_blank/window.open 不会改变当前页，
  // 页面观察窗只能看到“旧页没变”；包一层 ask，回执里补上新页并切过去。
  const ask = createAskWithTabs(b, talk.ask, createClock({}));
  // 下游（命令/窗口控制/存储）按名字取能力，不关心它来自生命周期还是对话层。
  const caps = { ...core, ...talk, ask };
  const commands = createCommands(b, caps);
  return {
    current: core.current,
    ask,
    open: commands.open,
    tab: commands.tab,
    back: commands.back,
    html: commands.html,
    control: createControl(b, caps),
    storage: createStorage(b, caps),
    data: createData(b),
  };
}
