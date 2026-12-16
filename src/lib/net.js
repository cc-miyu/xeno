// 环回地址的唯一字面量。别再在别处写 127.0.0.1 的点分形式：
// 版本号替换曾经把 `127.0.0.1` 里的 `27.0.0` 当成版本戳，一路改到 127.0.8.1。

// 127.0.0.0/8 整段都是环回。写死 127.0.0.1 会把 127.0.8.1 这类地址误判成公网，
// 补成 https 落在本机中继上就是 SSL 错误。
const LOCAL_HOST = /^(?:localhost|127\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|0\.0\.0\.0|\[::1\]|\[::\])(?::[0-9]+)?(?:[/?#]|$)/i;

export const isLocalHost = (host) => LOCAL_HOST.test(String(host || ""));

// 本机与内网地址：fetch 是带 <all_urls> 的直连，不加这道门，模型一句话就能读
// 本机中转、路由管理页、云元数据（169.254.169.254）。解析失败一律按内网处理——
// 宁可疑，不放行。
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function privateV4(host) {
  const m = V4.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a > 255 || b > 255 || Number(m[3]) > 255 || Number(m[4]) > 255) return false;
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168);
}

// URL 解析器会把 IPv4 映射的 IPv6 归一成 `::ffff:7f00:1` 这种十六进制写法，
// 还原成点分 v4 再套同一套私网规则，避免 `[::ffff:127.0.0.1]` 从正则旁边溜过去。
function mappedV4(host) {
  const m = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!m) return "";
  const hi = parseInt(m[1], 16);
  const lo = parseInt(m[2], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

function privateV6(host) {
  if (host === "::" || host === "::1") return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  if (/^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (host.startsWith("::ffff:")) {
    const v4 = mappedV4(host);
    return !v4 || privateV4(v4);
  }
  return false;
}

const stripHost = (value) => String(value || "").replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();

// 已解析出的单个 IP（A/AAAA）是否属于本机/内网；格式不认识也按内网 fail-closed。
export function isPrivateAddress(input) {
  const h = stripHost(input);
  if (!h) return true;
  if (h.includes(":")) return privateV6(h);
  const m = V4.exec(h);
  if (!m) return true;
  if (Number(m[1]) > 255 || Number(m[2]) > 255 || Number(m[3]) > 255 || Number(m[4]) > 255) return true;
  return privateV4(h);
}

export function isIpLiteral(input) {
  const h = stripHost(input);
  return V4.test(h) || h.includes(":");
}

export function isPrivateHost(input) {
  try {
    const u = new URL(String(input));
    if (u.protocol !== "http:" && u.protocol !== "https:") return true;
    const h = stripHost(u.hostname);
    if (!h) return true;
    if (h === "localhost" || h.endsWith(".localhost")) return true;
    return h.includes(":") ? privateV6(h) : privateV4(h);
  } catch (e) { return true; }
}

// file: 本地文件页既不能由模型打开，也不能进入页面读取/截图上下文。
export function isFileUrl(input) {
  try { return new URL(String(input)).protocol === "file:"; } catch (e) { return false; }
}