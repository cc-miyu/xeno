import spec from "../../../../contracts/config.json" with { type: "json" };
import { fail } from "../../../core/index.js";

export const STORAGE_KEY = spec.storageKey;
export const ENDPOINT = spec.fields.baseUrl.def;
export const OC_BASE = spec.fields.ocBase.def;

// 24.x 时代写死的本机地址，只作为「存量配置迁移源」存在，不是第二份默认值：
// OC_BASE 是当前默认（改它，新装用户跟着变），这个正则代表历史事实
// （老用户 storage 里可能就存着这个串），两者语义不同，不能合并。
const OC_BASE_LEGACY = /^http:\/\/127\.0\.0\.1:49375\/v1\/?$/i;

export const WAITS = [
  { id: "0", requestMs: 0, turnMs: 300000, label: "不限", blurb: "一直等，5 分钟兜底" },
  { id: "20000", requestMs: 20000, turnMs: 300000, label: "20 秒", blurb: "默认" },
  { id: "60000", requestMs: 60000, turnMs: 300000, label: "60 秒", blurb: "慢但稳" },
  { id: "8000", requestMs: 8000, turnMs: 120000, label: "8 秒", blurb: "快手，容易剪断" },
];

const FIELDS = spec.fields;
const FIELD_KEYS = Object.keys(FIELDS);
const printable = (v) => String(v == null ? "" : v).replace(/[^\x21-\x7E]/g, "");

function makeCleaner(f) {
  f = f || {};
  switch (f.rule) {
    case "url": {
      const max = f.max || 200;
      return (value, def) => {
        const s = printable(value == null ? def : value).trim().slice(0, max);
        return /^https?:\/\//i.test(s) ? s : def;
      };
    }
    case "secret": {
      const max = f.max || 120;
      // 钥匙字段可以写多个号（换行 / 空格 / 逗号 / 分号 / 竖线分隔）：公共免费池
      // 是按号限次的，一个号用完换下一把。旧实现 printable() 会把空白直接删掉，
      // 两把钥匙会粘成一把（"k1k2"）——所以先按分隔符拆，再逐把过滤。存成逗号串。
      return (value, def) => {
        const raw = String(value == null ? def : value);
        const out = [];
        for (const part of raw.split(/[\s,;|]+/)) {
          const one = printable(part).trim().slice(0, max);
          if (one && !out.includes(one)) out.push(one);
        }
        return out.join(",").slice(0, max);
      };
    }
    case "ascii": {
      const max = f.max || 120;
      return (value, def) => printable(value == null ? def : value).trim().slice(0, max);
    }
    case "token": {
      const max = f.max || 64;
      return (value, def) => printable(value == null ? def : value).replace(/[^0-9a-zA-Z]/g, "").slice(0, max);
    }
    case "slug": {
      // 只保留 charset 允许的字符；以前这里是正向字符类，replace 会把
      // 合法字符全部删掉，ocModel/ocAgent 一填就被清成空串。
      const deny = new RegExp("[^" + (f.charset || "\\w\\-.:/") + "]", "g");
      const max = f.max || 80;
      return (value, def) => {
        const raw = value == null ? def : value;
        return String(raw == null ? "" : raw).trim().replace(deny, "").slice(0, max);
      };
    }
    case "text": {
      const max = f.max || 1000;
      return (value, def) => String(value == null ? def : value).trim().slice(0, max);
    }
    case "enum": {
      const values = f.values || [];
      return (value, def) => (values.includes(value) ? value : def);
    }
    case "bool":
      return (value, def) => (value == null ? def : value) === true;
    case "int": {
      const min = Number.isFinite(f.min) ? f.min : -Infinity;
      const max = Number.isFinite(f.max) ? f.max : Infinity;
      return (value, def) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return def;
        return Math.max(min, Math.min(max, Math.round(n)));
      };
    }
    case "intEnum": {
      const values = f.values || [];
      return (value, def) => {
        const n = Number(value);
        return values.includes(n) ? n : def;
      };
    }
    case "stringList": {
      const max = f.max || 80;
      const maxItems = f.maxItems || 12;
      return (value, def) => {
        const arr = Array.isArray(value) ? value : def;
        const out = [];
        const seen = new Set();
        for (const x of arr) {
          const s = printable(x).trim().slice(0, max);
          if (s && !seen.has(s)) { seen.add(s); out.push(s); }
          if (out.length >= maxItems) break;
        }
        return out;
      };
    }
    case "rawArray": {
      const maxItems = f.maxItems || 8;
      return (value, def) => (Array.isArray(value) ? value : def).slice(0, maxItems);
    }
    default:
      return (value) => value;
  }
}

const CLEANERS = Object.create(null);
for (const key of FIELD_KEYS) CLEANERS[key] = makeCleaner(FIELDS[key]);

export function defaults() {
  const out = {};
  for (const key of FIELD_KEYS) out[key] = CLEANERS[key](FIELDS[key].def, FIELDS[key].def);
  return out;
}

export const DEFAULTS = defaults();

const MIGRATIONS = spec.migrations || [];

function migrate(input) {
  const src = input && typeof input === "object" ? input : {};
  let v = Number(src.schema) || 0;
  const raw = Object.assign({}, src);
  for (const step of MIGRATIONS) {
    if (Number(step.from) !== v) continue;
    for (const [from, to] of Object.entries(step.renames || {})) {
      if (from in raw && !(to in raw)) raw[to] = raw[from];
      delete raw[from];
    }
    v = Number(step.to) || v;
  }
  // 2/3 代没有字段变化，只是版本号；空迁移表不再保留，统一归一到当前 schema。
  if (v > 0 && v < 4) v = 4;
  raw.schema = v || 1;
  return raw;
}

export function coerceConfig(input) {
  const raw = migrate(input);
  const out = {};
  for (const key of FIELD_KEYS) out[key] = CLEANERS[key](raw[key], DEFAULTS[key]);
  // 旧版新链路留下的 4010/v1 配置，直接拉回 v2 原生 /api 老链路。
  if (out.ocBase && /^(?:http:\/\/)?(?:127\.0\.0\.1|localhost):(?:4010|49374)(?:\/v1)?\/?$/i.test(out.ocBase)) {
    out.ocBase = OC_BASE;
    if (out.ocKey === "local") out.ocKey = "miyu-local-bridge";
  }
  if (out.ocBase && OC_BASE_LEGACY.test(out.ocBase)) out.ocBase = OC_BASE;
  return out;
}

export function createStore(storage, key, opt) {
  const k = key || STORAGE_KEY;
  const o = opt || {};
  const seeded = o.seedOnceKey || (k + ".seeded");
  const relaySeeded = k + ".relaySeeded";
  const log = o.log || { warn() {} };
  // 保存串行化：seed、自动改 lane、UI 保存可能同时发生，
  // 并发写 storage.local 会让最后一次覆盖前一次，表现为“刚填的钥匙又没了”。
  let writeChain = Promise.resolve();

  const store = {
    async load() {
      const got = await storage.get(k);
      const raw = got && got[k];
      let cfg = coerceConfig(raw || {});
      let seedCache;
      const takeSeed = async () => {
        if (seedCache === undefined) {
          try { seedCache = await o.seed(); } catch (e) {
            log.warn("seed read failed", { stage: "config-seed", code: (e && e.code) || "E_INTERNAL", traceId: (e && e.traceId) || "" });
            seedCache = null;
          }
        }
        return seedCache;
      };
      if (o.seed && !cfg.ocKey) {
        let used = false;
        try {
          const f = await storage.get(seeded);
          used = !!(f && f[seeded]);
        } catch (e) { used = false; }
        if (!used) {
          const s = await takeSeed();
          const seedKey = s && String(s.ocKey || "").trim();
          if (seedKey) {
            cfg = await store.save(Object.assign({}, cfg, {
              ocKey: seedKey,
              ocBase: s.ocBase ? String(s.ocBase) : cfg.ocBase,
            }));
            try { await storage.set({ [seeded]: true }); } catch (e) {
              log.warn("seed marker write failed", { stage: "config-seed", code: (e && e.code) || "E_CONFIG_SAVE", traceId: (e && e.traceId) || "" });
            }
          }
        }
      }
      // relay seed 不能只认“补过一次”的布尔值：重装后 xpi 里的 token/port
      // 会换，但 storage.local 仍留着旧值，扩展就会一直拿旧 token 去连新中转。
      // 这里把已应用的 seedToken 存下来，只有 seed 真变了才覆盖；用户手改过
      // 的 token 在 seed 没变时保持不动。
      if (o.seed) {
        const s2 = await takeSeed();
        const seedToken = s2 && String(s2.relayToken || "").trim();
        const seedPort = Number(s2 && s2.relayPort) || 0;
        let applied = "";
        try {
          const f2 = await storage.get(relaySeeded);
          const v = f2 && f2[relaySeeded];
          applied = typeof v === "string" ? v : "";
        } catch (e) { applied = ""; }
        const same = seedToken && cfg.relayToken === seedToken && (!seedPort || Number(cfg.relayPort) === seedPort);
        const seedChanged = !!seedToken && seedToken !== applied;
        if (seedToken && !same && (seedChanged || !cfg.relayToken || cfg.relayToken === seedToken)) {
          cfg = await store.save(Object.assign({}, cfg, {
            relayToken: seedToken,
            relayPort: seedPort || cfg.relayPort,
          }));
        }
        if (seedToken && applied !== seedToken) {
          try { await storage.set({ [relaySeeded]: seedToken }); } catch (e) {
            log.warn("relay seed marker write failed", { stage: "config-seed", code: (e && e.code) || "E_CONFIG_SAVE", traceId: (e && e.traceId) || "" });
          }
        }
      }
      return cfg;
    },
    save(next) {
      const run = async () => {
        // 先读旧值再合并：内部自动改 lane 只传 { lanes }，
        // 旧实现会用 DEFAULTS 把 key / zenKey / ocKey 全部清空。
        let base = DEFAULTS;
        try {
          const got = await storage.get(k);
          if (got && got[k]) base = coerceConfig(got[k]);
        } catch (e) {
          base = DEFAULTS;
        }
        const clean = coerceConfig(Object.assign({}, base, next || {}));
        await storage.set({ [k]: clean });
        // 写后读回：storage.local 配额满 / 被同步层回滚时 set 可能“成功返回”，
        // 这里必须确认真的落盘，否则 UI 会显示已保存、重启后配置消失。
        let back = null;
        try {
          const got2 = await storage.get(k);
          back = got2 && got2[k];
        } catch (e) {
          throw fail("E_CONFIG_SAVE", { message: "配置写入后读回失败：" + String((e && e.message) || e) });
        }
        if (!back || JSON.stringify(coerceConfig(back)) !== JSON.stringify(clean)) {
          throw fail("E_CONFIG_SAVE", { message: "配置写入后读回不一致，浏览器存储没有真正保存" });
        }
        return clean;
      };
      const job = writeChain.then(run);
      writeChain = job.then(() => {}, () => {});
      return job;
    },
    reset() {
      // reset 也要排进同一条写链；否则它可能插在 save 的 set 前面，
      // 用户点“恢复默认”之后又被上一次保存写回来。
      const job = writeChain.then(async () => {
        await storage.remove(k);
        return coerceConfig({});
      });
      writeChain = job.then(() => {}, () => {});
      return job;
    },
  };
  return store;
}

export function assertSavable(cfg) {
  if (!Array.isArray(cfg.lanes)) throw fail("E_TOOL_ARGS", { message: "lanes 不是数组" });
  if (cfg.lanes.length === 0) throw fail("E_TOOL_ARGS", { message: "一个模型都没勾，保存会得到空池" });
  return cfg;
}
