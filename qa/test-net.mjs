// net.fetch：本机/内网地址拦截必须覆盖重定向，不能只在工具入口查初始 URL。
// 跑法：node qa/test-net.mjs
import assert from "node:assert/strict";
import { createNet } from "../src/services/net.fetch/impl/net.js";
import { createRedirectGuard, installRedirectGuard } from "../src/entries/background/redirect-guard.js";
import { isPrivateHost } from "../src/lib/net.js";

let bad = 0;
const ok = (name, cond, extra) => {
  if (!cond) { bad += 1; console.log("✗ " + name + (extra ? "\n  " + extra : "")); }
  else console.log("✓ " + name);
};

// 1. 地址判定：IPv4/IPv6/映射地址/localhost 结尾点号/非 http scheme 均按内网/拒绝处理。
for (const u of [
  "http://127.0.0.1:49380/status",
  "http://localhost:8080",
  "http://localhost./",
  "http://localhost../",
  "http://169.254.169.254/latest",
  "http://192.168.1.1",
  "http://10.0.0.1",
  "http://172.16.0.1",
  "http://100.100.100.200/",
  "http://0/",
  "http://2130706433/",
  "http://0x7f000001/",
  "http://0177.0.0.1/",
  "http://127.1/",
  "http://127.0.0.1./",
  "http://172.31.255.255/",
  "http://[::1]:80",
  "http://[::]/",
  "http://[0:0:0:0:0:0:0:1]/",
  "http://[fe80::1]/",
  "http://[fd12::1]/",
  "http://[::ffff:127.0.0.1]/",
  "http://[::ffff:10.0.0.1]/",
  "http://[::ffff:0:127.0.0.1]/",
  "file:///etc/passwd",
  "not a url",
]) {
  ok("判为内网/拒绝：" + u, isPrivateHost(u) === true, String(isPrivateHost(u)));
}
for (const u of [
  "https://example.com/a",
  "http://20.205.243.166/",
  "https://sub.example.org/path?q=1",
  "https://10.example.com/",
  "https://0.example.com/",
  "https://localhost.example.com/",
  "https://172.32.0.1/",
  "https://172.15.255.255/",
  "https://100.128.0.1/",
  "https://[2001:4860:4860::8888]/",
]) {
  ok("判为公网：" + u, isPrivateHost(u) === false, String(isPrivateHost(u)));
}

// 造响应替身：记录 body 是否被读/取消，用来证明拦截前没有把正文交出去。
function fakeResponse(url, text, opt) {
  const state = { read: 0, cancel: 0 };
  const bytes = new TextEncoder().encode(text || "ok");
  let sent = false;
  const body = {
    getReader() {
      if (opt && opt.noReader) throw new Error("不应该拿 reader");
      return {
        async read() {
          state.read += 1;
          if (sent) return { value: undefined, done: true };
          sent = true;
          return { value: bytes, done: false };
        },
        async cancel() { state.cancel += 1; },
      };
    },
    async cancel() { state.cancel += 1; },
  };
  return {
    state,
    res: {
      ok: true,
      status: 200,
      url,
      headers: { get: (k) => (String(k).toLowerCase() === "content-type" ? "text/plain; charset=utf-8" : null) },
      body,
    },
  };
}

// 2. fetchText 入口自己也要拦内网：即使绕过 risk 直接调用 worker，也不能发请求。
{
  let calls = 0;
  const net = createNet(async () => { calls += 1; return fakeResponse("https://example.com", "x").res; });
  let err = null;
  await net.fetchText({ url: "http://127.0.0.1:49380/status" }).catch((e) => { err = e; });
  ok("入口拦截内网 URL：E_TOOL_BLOCKED", err && err.code === "E_TOOL_BLOCKED", err && err.code);
  ok("入口拦截内网 URL：没有发出 fetch", calls === 0, "calls=" + calls);
}

// 3. 公网 URL 最终被重定向到内网：即使 webRequest 没拦住，网络层也必须在读正文前拒绝并取消 body。
{
  const f = fakeResponse("http://127.0.0.1:49380/secret", "SECRET", { noReader: true });
  const net = createNet(async () => f.res);
  let err = null;
  await net.fetchText({ url: "https://public.example/redirect" }).catch((e) => { err = e; });
  ok("重定向到内网：E_TOOL_BLOCKED", err && err.code === "E_TOOL_BLOCKED", err && err.code);
  ok("重定向到内网：没有读正文", f.state.read === 0, "read=" + f.state.read);
  ok("重定向到内网：取消 body", f.state.cancel >= 1, "cancel=" + f.state.cancel);
}

// 4. 公网 URL 重定向后仍是公网：正常读取正文，不误伤。
{
  const f = fakeResponse("https://public.example/final", "hello public");
  const net = createNet(async () => f.res);
  const got = await net.fetchText({ url: "https://public.example/start" });
  ok("公网→公网重定向正常返回", got.text.includes("hello public"), JSON.stringify(got));
}

// 4b. 响应没有给出最终地址：无法确认是否发生重定向，按不可信拒绝且不读正文。
{
  const f = fakeResponse("", "UNKNOWN", { noReader: true });
  const net = createNet(async () => f.res);
  let err = null;
  await net.fetchText({ url: "https://public.example/start" }).catch((e) => { err = e; });
  ok("最终地址缺失：E_TOOL_BLOCKED", err && err.code === "E_TOOL_BLOCKED", err && err.code);
  ok("最终地址缺失：没有读正文", f.state.read === 0, "read=" + f.state.read);
}

// 4c. 搜索请求重定向到内网：同样不能读正文，且取消 body。
{
  const f = fakeResponse("http://127.0.0.1:49380/secret", "SECRET", { noReader: true });
  const net = createNet(async (u) => {
    if (String(u).includes("duckduckgo")) throw new Error("ddg down");
    return f.res;
  });
  let err = null;
  await net.search({ query: "x" }).catch((e) => { err = e; });
  ok("搜索重定向到内网：不读正文", f.state.read === 0, "read=" + f.state.read);
  ok("搜索重定向到内网：取消 body", f.state.cancel >= 1, "cancel=" + f.state.cancel);
  ok("搜索重定向到内网：报错含拦截提示", /内网|拦截/.test(String(err && err.message)), err && err.message);
}

// 4d. 搜索响应没给最终地址：同样按不可信拒绝且不读正文。
{
  const f = fakeResponse("", "UNKNOWN", { noReader: true });
  const net = createNet(async (u) => {
    if (String(u).includes("duckduckgo")) throw new Error("ddg down");
    return f.res;
  });
  let err = null;
  await net.search({ query: "x" }).catch((e) => { err = e; });
  ok("搜索最终地址缺失：报错含拦截提示", /拦截/.test(String(err && err.message)), err && err.message);
  ok("搜索最终地址缺失：不读正文", f.state.read === 0, "read=" + f.state.read);
}

// 5. webRequest 取消重定向时 fetch 抛 TypeError：包装成可读的 E_NET；主动取消仍保持 AbortError。
{
  const net = createNet(async () => { throw new TypeError("NetworkError when attempting to fetch resource."); });
  let err = null;
  await net.fetchText({ url: "https://public.example/redirect" }).catch((e) => { err = e; });
  ok("重定向被浏览器取消：E_NET", err && err.code === "E_NET", err && err.code);
  ok("重定向被浏览器取消：提示指向安全策略", /安全策略/.test(String(err && err.message)), err && err.message);
}
{
  const abort = Object.assign(new Error("用户停止"), { name: "AbortError" });
  const net = createNet(async () => { throw abort; });
  let err = null;
  await net.fetchText({ url: "https://public.example/start" }).catch((e) => { err = e; });
  ok("主动取消：AbortError 不被改写", err === abort && err.name === "AbortError", err && err.name);
}

// 6. 浏览器层拦截器：只拦 net.worker 的 GET 落到内网；POST 本机 OCR、后台本机中转、普通页面不受影响。
{
  const worker = "moz-extension://abc/net.worker.js";
  const guard = createRedirectGuard(worker);
  const hit = (url, method, origin) => guard({ url, method, originUrl: origin });
  ok("worker 公网 GET 放行", hit("https://example.com/a", "GET", worker) === null);
  ok("worker 内网 GET 取消", hit("http://127.0.0.1:49380/status", "GET", worker)?.cancel === true);
  ok("worker 元数据 GET 取消", hit("http://169.254.169.254/latest", "GET", worker)?.cancel === true);
  ok("worker 内网 POST（本机 OCR）放行", hit("http://127.0.0.1:49380/ocr", "POST", worker) === null);
  ok("后台页面本机请求放行", hit("http://127.0.0.1:49375/api", "GET", "moz-extension://abc/_generated_background_page.html") === null);
  ok("普通标签页内网浏览放行", hit("http://192.168.1.1/", "GET", "https://some.site/") === null);
  ok("无 origin 信息不放行也不误伤", hit("http://127.0.0.1:1/", "GET", "") === null);
}

// 7. 拦截器注册：必须带 blocking 选项，否则 webRequest 只会观察不能取消。
{
  const calls = [];
  const api = {
    webRequest: {
      onBeforeRequest: {
        addListener: (...a) => calls.push(a),
      },
    },
  };
  const g = installRedirectGuard(api, "moz-extension://abc/net.worker.js");
  ok("注册成功", typeof g === "function", typeof g);
  ok("filter 限定 xmlhttprequest", calls.length === 1 && calls[0][1].types?.[0] === "xmlhttprequest", JSON.stringify(calls[0] && calls[0][1]));
  ok("带 blocking 选项", calls.length === 1 && Array.isArray(calls[0][2]) && calls[0][2].includes("blocking"), JSON.stringify(calls[0] && calls[0][2]));
  ok("缺少 webRequest 时安全返回 null", installRedirectGuard({}, "x") === null);
}

if (bad) { console.log("\n" + bad + " 项没过"); process.exit(1); }
console.log("\nnet.fetch 重定向防护全过");