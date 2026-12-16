import { isPrivateHost } from "../../lib/net.js";

// net.worker 是网页内容的唯一出口。Firefox 的 fetch 会自动跟随 302，
// 而 redirect:"manual" 在这里只能拿到 opaqueredirect（没有 Location 头），
// 所以每一跳重定向都要在真正发出请求前由 webRequest 拦下：
// worker 发起的 GET 一旦落到本机/内网/元数据地址，直接取消这次请求。
// postJSON（本机 OCR 等 POST）不是 GET，不受这道门影响；
// 站点自己的正常浏览（originUrl 不是 worker）也不受影响。
export function createRedirectGuard(workerOrigin) {
  const origin = String(workerOrigin || "");
  return function onBeforeRequest(details) {
    if (!origin || !details) return null;
    const from = String(details.originUrl || details.documentUrl || "");
    if (from !== origin) return null;
    if (String(details.method || "GET").toUpperCase() !== "GET") return null;
    return isPrivateHost(details.url) ? { cancel: true } : null;
  };
}

export function installRedirectGuard(api, workerOrigin) {
  const wr = api && api.webRequest;
  if (!wr || typeof wr.onBeforeRequest?.addListener !== "function") return null;
  const guard = createRedirectGuard(workerOrigin);
  wr.onBeforeRequest.addListener(
    guard,
    { urls: ["<all_urls>"], types: ["xmlhttprequest"] },
    ["blocking"],
  );
  return guard;
}