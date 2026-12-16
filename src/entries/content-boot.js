import { installPageAgent } from "../services/browser.page/index.js";

// 页面脚本只做一件事：同步装好消息监听，再让后台的第一次 ask 能立刻拿到回话。
// 这里不再建 kernel 宿主：省一次 boot，也消掉“注入完成但监听还没挂上”的竞态。
try {
  // 内容脚本沙箱里有 browser；被别的方式注入时退化成 null，installPageAgent 会自己返回。
  installPageAgent({ window, document, browser: globalThis.browser || globalThis.chrome || null });
} catch (e) {
  /* best-effort：页面脚本注入失败不打扰页面内容 */
}
