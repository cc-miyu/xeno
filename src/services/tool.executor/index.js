import * as ex from "./impl/executor.js";
import { defineService } from "../../core/index.js";
import * as registry from "../../lib/tools/index.js";
import manifest from "./service.json" with { type: "json" };
import contract from "./contracts.json" with { type: "json" };
import { checkArgs } from "../../lib/op-contract.js";

export * from "./impl/executor.js";
export { manifest };

export function create(ctx) {
  const tabs = ctx.port("browser.tabs");
  const net = ctx.port("net.fetch");
  const api = ex.createExecutor({
    clock: ctx.clock,
    // 危险动作的确认交给宿主服务；没有侧栏时宁可失败，也不静默放行。
    confirm: (ctx.services && ctx.services.confirm) || null,
    registry: registry,
    read: (a, c) => tabs.ask("read", a, { tabId: c.tabId, signal: c.signal }),
    wait: (a, c) => tabs.ask("wait", a, { tabId: c.tabId, signal: c.signal }),
    click: (a, c) => tabs.ask("click", a, { tabId: c.tabId, signal: c.signal }),
    type: (a, c) => tabs.ask("type", a, { tabId: c.tabId, signal: c.signal }),
    press: (a, c) => tabs.ask("press", a, { tabId: c.tabId, signal: c.signal }),
    scroll: (a, c) => tabs.ask("scroll", a, { tabId: c.tabId, signal: c.signal }),
    // 任务上下文已经锁定要看哪一页；browser_act 的页内动作也要跟这个 tab，
    // 不能因为用户临时切到别的标签就点错页面。
    act: (a, c) => tabs.control(c && c.tabId != null ? Object.assign({}, a, { tabId: c.tabId }) : a),
    query: (a, c) => tabs.ask("query", a, { tabId: c.tabId, signal: c.signal }),
    storage: (a, c) => tabs.storage(c && c.tabId != null ? Object.assign({}, a, { tabId: c.tabId }) : a),
    clip: (a, c) => tabs.ask("clip", a, { tabId: c.tabId, signal: c.signal }),
    data: (a, c) => tabs.data(a, c),
    back: (a, c) => tabs.back(c && c.tabId != null ? Object.assign({}, a, { tabId: c.tabId }) : a),
    open: (a, c) => tabs.open(a, c),
    tab: (a) => tabs.tab(a),
    html: (a) => tabs.html(a),
    fetch: (a, c) => net.fetchText(a, { signal: c && c.signal }),
    search: (a, c) => net.search(a, { signal: c && c.signal }),
    // 工具超时要刷新的是它自己那个 tab，不是当前活动 tab；tabs.reload 这个方法
    // 从来就不在 browser.tabs 的门面上，旧回调实际每次都会 TypeError，
    // 页面根本没有被刷新。这里走已有的 control("reload")，并显式带 tabId。
    kill: async (ctx) => {
      // executor 已经把这次调用的 tabId 解析成数值；这里不能再执行
      // ctx.tabId 函数，否则超时前切页会刷新用户的新页面。解析失败为 0
      // 时宁可跳过 reload，也不把 0 当成当前活动页。
      const id = Number(ctx && ctx.tabId) || 0;
      if (!id) return { text: "没有锁定标签页，跳过刷新", meta: { skipped: true } };
      return tabs.control({ action: "reload", id });
    },
  });
  const run = api.run;
  api.run = async (name, payload, callCtx) => {
    checkArgs("tool.executor", contract, "run", [name, payload, callCtx]);
    return run(name, payload, callCtx);
  };
  return defineService(api, { health: () => ({ ok: true, calls: api.history().length }) });
}
