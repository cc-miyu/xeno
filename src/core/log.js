// 只列真正的凭证字段。cmd 是命令文本，不是钥匙；把它也刷成 *** 会让
// “用户到底执行了什么”永久消失在日志里，排障时只能猜。
const SECRET = /^(key|zenKey|openrouterKey|ocKey|token|relayToken|password|authorization)$/i;

function scrub(obj) {
  if (!obj || typeof obj !== "object") return obj;
  if (Array.isArray(obj)) return obj.map(scrub);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET.test(k)) out[k] = typeof v === "string" && v ? "***" : v;
    else if (v && typeof v === "object") out[k] = scrub(v);
    else out[k] = v;
  }
  return out;
}

export function createLog(opt) {
  const o = opt || {};
  const sink = o.sink || (typeof console !== "undefined" ? console : { debug() {}, info() {}, warn() {}, error() {} });
  const ring = [];
  const cap = Number(o.ring) > 0 ? Number(o.ring) : 200;
  const level = o.level || "info";
  const order = { debug: 10, info: 20, warn: 30, error: 40 };

  const write = (lv, event, fields, scope, traceId) => {
    if (order[lv] < order[level]) return;
    const row = { t: Date.now(), level: lv, scope, event, traceId: traceId || "", ...scrub(fields || {}) };
    ring.push(row);
    if (ring.length > cap) ring.shift();
    const line = "[" + scope + "] " + event + (row.traceId ? " (" + row.traceId + ")" : "");
    if (typeof sink[lv] === "function") sink[lv](line, row);
  };

  const make = (scope, traceId) => ({
    scope,
    traceId: traceId || "",
    debug: (event, fields) => write("debug", event, fields, scope, traceId),
    info: (event, fields) => write("info", event, fields, scope, traceId),
    warn: (event, fields) => write("warn", event, fields, scope, traceId),
    error: (event, fields) => write("error", event, fields, scope, traceId),
    child: (sub, id) => make(scope + "/" + sub, id || traceId),
    withTrace: (id) => make(scope, id),
  });

  const root = make(o.scope || "miyu", o.traceId || "");
  root.recent = () => ring.slice();
  root.clear = () => { ring.length = 0; };
  return root;
}

export const noopLog = createLog({ level: "error" });
