// 安全短序列化：错误路径、记账、工具回执都要说明“给了什么参数”。
// JSON.stringify 遇到带环对象会抛，不能让它盖掉真正的 E_TOOL_ARGS。
// secret 是工具自己声明的敏感参数名（密码、验证码、JS 源码），历史里只留长度。
export function brief(value, cap, secret) {
  const limit = Number(cap) > 0 ? Number(cap) : 200;
  try {
    if (typeof value === "string") return value.slice(0, limit);
    const s = JSON.stringify(secret && secret.length ? mask(value, secret) : value);
    return String(s == null ? "" : s).slice(0, limit);
  } catch (e) {
    try { return String(value == null ? "" : value).slice(0, limit); } catch (e2) { return "（无法序列化）"; }
  }
}

export function mask(v, keys) {
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const k of Object.keys(v)) {
    const hit = keys.indexOf(k) >= 0;
    out[k] = hit && v[k] != null ? "••••(" + String(v[k]).length + " 字)" : v[k];
  }
  return out;
}

function cutAt(s, cap) {
  if (s.length <= cap) return s.length;
  const floor = Math.max(0, Math.floor(cap * 0.75));
  for (let i = cap; i > floor; i -= 1) {
    const ch = s[i - 1];
    if (ch === "\n" || ch === "。" || ch === "！" || ch === "？" || ch === "；" || ch === "." || ch === ";") return i;
  }
  return cap;
}

export function truncate(s, cap, cursor) {
  const text = String(s == null ? "" : s);
  const start = Math.max(0, Number(cursor) || 0);
  const rest = text.slice(start);
  if (rest.length <= cap) return { text: rest, hasMore: false, cursor: 0, total: text.length, from: start };
  const n = cutAt(rest, cap);
  return {
    text: rest.slice(0, n),
    hasMore: true,
    cursor: start + n,
    total: text.length,
    from: start,
    note: "（这里只给了第 " + (start + 1) + "–" + (start + n) + " 字，共 " + text.length + " 字；要后面的就带 cursor=" + (start + n) + " 再读一次）",
  };
}

// Firefox 内部页与本地文件页没有可注入的页面盒；这类 URL 不等待 sendMessage，直接给结论。
// file: 在 page-talk / screen.vision 还有更早的 E_TOOL_BLOCKED 拦截，这里再兜一层。
export function isInternal(url) {
  return /^(about|chrome|resource|moz-extension|view-source|file):/i.test(String(url || ""));
}
