export function registerMisc({ bus, host, log }) {
  bus.on("tool", async (args) => {
    // 面板可以锁定一个标签页跑动作；没有 tabId 时才回落到当前页。
    // 不接 confirmed：确认只能从 confirm 通道走，这里直通等于绕过闸门。
    const ctx = {};
    const tabId = Number(args.tabId);
    if (Number.isInteger(tabId) && tabId > 0) ctx.tabId = tabId;
    return host.api("tool.executor").run(args.name, args.args || {}, ctx);
  });
  bus.on("capture", async () => host.api("screen.vision").capture());
  bus.on("gpu", () => host.api("screen.vision").gpuInfo());
  bus.on("trace", async () => host.api("transport.gateway").trace());
  bus.on("cache", async () => host.api("transport.gateway").cacheStats());
  bus.on("calls", async () => host.api("tool.executor").history());
  bus.on("logs", async () => log.recent());
}
