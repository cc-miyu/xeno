import * as core from "../core/index.js";
import * as uiGpu from "../services/ui.gpu/index.js";
import * as uiShell from "../services/ui.shell/index.js";
import * as uiStream from "../services/ui.stream/index.js";
import * as uiSettings from "../services/ui.settings/index.js";

const clock = core.createClock();
const log = core.createLog({ scope: "panel", level: "warn" });

// 侧栏同样要兜底：流式渲染、缓存、粘贴这些路径很多是 fire-and-forget，
// 漏一个 catch 就是“界面上什么都不动”，日志里连一行都没有。
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("unhandledrejection", (ev) => {
    const r = ev && ev.reason;
    log.error("unhandledrejection", { message: String((r && r.message) || r || ""), code: String((r && r.code) || "") });
  });
}

const host = core.createKernel({
  name: "panel",
  clock,
  services: [uiGpu, uiStream, uiSettings, uiShell],
});

host.boot().then(() => {
  host.api("ui.shell").mountPanel({
    app: document.getElementById("app"),
    port: browser.runtime.connect({ name: "miyu-panel" }),
  });
}).catch((e) => {
  const app = document.getElementById("app");
  if (app) app.textContent = "面板服务没起来：" + String((e && e.message) || e);
});
