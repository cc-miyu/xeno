import { isIpLiteral, isPrivateAddress, isPrivateHost } from "../../lib/net.js";

// net.worker 是网页内容的唯一出口。Firefox 的 fetch 会自动跟随 302，
// 而 redirect:"manual" 在这里只能拿到 opaqueredirect（没有 Location 头），
// 所以每一跳重定向都要在真正发出请求前由 webRequest 拦下：
// worker 发起的 GET 一旦落到本机/内网/元数据地址，直接取消这次请求。
// 域名还要查 DNS：公网域名解析到 127.0.0.1 / 169.254.169.254 等私网地址时同样取消，
// 解析失败/没有地址 fail-closed。postJSON（本机 OCR 等 POST）不是 GET，不受这道门影响；
// 站点自己的正常浏览（originUrl 不是 worker）也不受影响。
const hostOf = (url) => {
  try { return new URL(String(url)).hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase(); }
  catch (e) { return ""; }
};

export function createRedirectGuard(workerOrigin, dnsApi) {
  const origin = String(workerOrigin || "");
  const resolve = dnsApi && typeof dnsApi.resolve === "function"
    ? (host) => dnsApi.resolve(host, ["bypass_cache"])
    : null;
  return function onBeforeRequest(details) {
    if (!origin || !details) return null;
    const from = String(details.originUrl || details.documentUrl || "");
    if (from !== origin) return null;
    if (String(details.method || "GET").toUpperCase() !== "GET") return null;
    if (isPrivateHost(details.url)) return { cancel: true };
    // 没有注入 DNS 解析器的调用方（例如只测同步字面量规则的旧单测）保持字面量放行；
    // 生产入口 installRedirectGuard 一定会接上解析器，缺 API 时使用 fail-closed 解析器。
    if (!resolve) return null;
    const host = hostOf(details.url);
    if (!host) return { cancel: true };
    if (isIpLiteral(host)) return null;
    return Promise.resolve().then(() => resolve(host)).then((record) => {
      const addresses = record && Array.isArray(record.addresses) ? record.addresses : [];
      if (!addresses.length) return { cancel: true };
      return addresses.some((ip) => isPrivateAddress(ip)) ? { cancel: true } : null;
    }, () => ({ cancel: true }));
  };
}

export function installRedirectGuard(api, workerOrigin, dnsApi) {
  const wr = api && api.webRequest;
  if (!wr || typeof wr.onBeforeRequest?.addListener !== "function") return null;
  // 生产环境没拿到 dns API 时不能退回只查字面量：域名解析器缺失就全部拒绝。
  const dns = dnsApi || (api && api.dns) || { resolve: () => Promise.reject(new Error("dns api missing")) };
  const guard = createRedirectGuard(workerOrigin, dns);
  wr.onBeforeRequest.addListener(
    guard,
    { urls: ["<all_urls>"], types: ["xmlhttprequest"] },
    ["blocking"],
  );
  return guard;
}
