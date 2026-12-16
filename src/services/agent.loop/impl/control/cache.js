// 只缓存“读了就还在”的只读结果；wait、点击、输入这类有时序或副作用，
// 复用会制造幽灵状态，宁可不省这一次。
export const CACHEABLE = new Set(["browser_read", "browser_fetch", "browser_search"]);

function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === "object") {
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = stable(v[k]);
    return out;
  }
  return v;
}

export function fingerprint(name, args, tabKey) {
  const tab = tabKey == null || tabKey === "" ? "" : String(tabKey);
  return String(name || "") + "\n" + JSON.stringify(stable(args || {})) + "\n" + tab;
}
