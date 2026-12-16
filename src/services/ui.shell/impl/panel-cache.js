// 面板启动缓存：只存“能立刻画出模型条”的安全字段，绝不落钥匙。
// 冷启动时先按上次的池子把选择器填好，再让后台 state 覆盖；用户看不到空白下拉，
// 输入预热也能在 state 回来之前就开始。
const KEY = "miyu.panel.v1";
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const CFG_KEYS = ["lanes", "mainModel", "showThink", "prewarm", "turnMs", "candidates", "requestMs"];
const POOL_KEYS = ["ref", "id", "prov", "label", "free", "bad", "cool", "usable", "checked", "caps", "tier"];

const safeCfg = (cfg) => {
  const out = {};
  if (!cfg || typeof cfg !== "object") return out;
  for (const k of CFG_KEYS) {
    const v = cfg[k];
    if (v === undefined || v === null) continue;
    if (k === "lanes") out[k] = Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 24) : [];
    else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
};

const safePool = (pool) => {
  if (!Array.isArray(pool)) return [];
  return pool.filter((m) => m && typeof m.ref === "string").slice(0, 40).map((m) => {
    const row = {};
    for (const k of POOL_KEYS) {
      const v = m[k];
      if (v === undefined || v === null) continue;
      if (k === "caps") row[k] = Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 8) : [];
      else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") row[k] = v;
    }
    return row;
  });
};

export function readPanelCache(win, version, now = Date.now()) {
  try {
    const store = win && win.localStorage;
    if (!store || !version) return null;
    const raw = store.getItem(KEY);
    if (!raw) return null;
    const box = JSON.parse(raw);
    if (!box || box.v !== version || !Number.isFinite(Number(box.at))) return null;
    if (now - Number(box.at) > MAX_AGE) return null;
    const pool = safePool(box.pool);
    if (!pool.length) return null;
    return { cfg: safeCfg(box.cfg), pool };
  } catch (e) {
    return null;
  }
}

export function writePanelCache(win, version, state, now = Date.now()) {
  try {
    const store = win && win.localStorage;
    if (!store || !version || !state) return false;
    store.setItem(KEY, JSON.stringify({
      v: version,
      at: now,
      cfg: safeCfg(state.cfg),
      pool: safePool(state.pool),
    }));
    return true;
  } catch (e) {
    return false;
  }
}
