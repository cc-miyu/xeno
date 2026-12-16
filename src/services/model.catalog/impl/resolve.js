import { COOL_MS } from "./health.js";
import { markPerf, readPerf } from "./perf.js";

// 一个钥匙字段里可以写多个号：逗号 / 分号 / 竖线 / 空白（含换行）分开。
// 公共免费池是按号算额度的（一个号一天几十次），所以「见底」只说明这个号用完，
// 不代表这一家不能用。这里只做拆分，轮换状态在 createResolve 里（keyAt）。
export function keyList(raw) {
  const out = [];
  for (const part of String(raw == null ? "" : raw).split(/[\s,;|]+/)) {
    const s = part.trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export function createResolve(ctx) {
  const { health, perf } = ctx;

  function keysOfProv(p, cfg) {
    if (!p) return [];
    const list = keyList(cfg && cfg[p.keyField]);
    if (list.length) return list;
    return p.key ? [String(p.key)] : [];
  }

  // 当前用第几个号。没有登记过就是第 0 个；配置改了之后越界取模，不另清状态。
  function keyOfProv(p, cfg) {
    const list = keysOfProv(p, cfg);
    if (!list.length) return "";
    const at = Number(ctx.keyAt.get(p.id)) || 0;
    return list[at % list.length];
  }

  // 额度见底 / 钥匙失效时调用：换到同一家的下一个号，返回新钥匙（没得换返回 ""）。
  // 只动「号」不动「线」：同一家的模型不用重选，换一把钥匙就能再发一次。
  function rotateKey(prov, cfg) {
    const v = ctx.view(cfg);
    const p = v.byProv.get(String(prov || ""));
    const list = p ? keysOfProv(p, cfg) : [];
    if (list.length < 2) return "";
    const at = ((Number(ctx.keyAt.get(p.id)) || 0) + 1) % list.length;
    ctx.keyAt.set(p.id, at);
    return list[at];
  }

  function keyOf(pid, cfg) {
    return keyOfProv(ctx.view(cfg).byProv.get(String(pid || "")) || null, cfg);
  }

  function splitRef(ref, v) {
    const s = String(ref || "");
    const i = s.indexOf("/");
    if (i > 0) {
      const head = s.slice(0, i);
      if (v.byProv.has(head)) return { prov: head, id: s.slice(i + 1) };
    }
    return { prov: "", id: s };
  }

  function resolve(ref, v) {
    const r = splitRef(ref, v);
    if (!r.id) return null;
    if (r.prov) return v.byRef.get(r.prov + "/" + r.id) || null;
    return v.byId.get(r.id) || null;
  }

  const find = (modelId, cfg) => resolve(modelId, ctx.view(cfg));
  const label = (id, cfg) => {
    const m = find(id, cfg);
    return m ? m.label : id;
  };

  // 已知模型引用直接查 health Map；不再为每个候选走 splitRef + view。
  function badAt(ref) {
    const t = health.get(ref);
    if (!t) return false;
    if (t <= Date.now()) { health.delete(ref); return false; }
    return true;
  }

  function healthKey(ref, cfg) {
    const v = ctx.view(cfg);
    const r = splitRef(ref, v);
    if (r.prov) return r.prov + "/" + r.id;
    if (!r.id) return "";
    const first = v.allById.get(r.id);
    return first ? first.prov + "/" + first.id : r.id;
  }

  // 生产路径传进来的都是完整 "provider/model" 引用；有斜杠就不用再
  // 走 splitRef + view。只有裸 model id 才需要探测它属于哪个 provider。
  const exactRef = (ref) => {
    const s = String(ref || "");
    return s.indexOf("/") > 0 ? s : "";
  };

  function markBad(ref, ms, cfg) {
    const k = exactRef(ref) || healthKey(ref, cfg);
    if (!k) return;
    health.set(k, Date.now() + (Number(ms) > 0 ? Number(ms) : COOL_MS));
  }

  function markOk(ref, cfg) {
    const k = exactRef(ref) || healthKey(ref, cfg);
    if (k) health.delete(k);
  }

  const clearHealth = () => { health.clear(); perf.clear(); };

  function markLatency(ref, ttft, ms, chars, cfg) {
    const k = exactRef(ref) || healthKey(ref, cfg);
    if (!k) return;
    markPerf(perf, k, ttft, ms, chars);
  }

  function perfOf(ref, cfg) {
    const k = exactRef(ref) || healthKey(ref, cfg || null);
    return readPerf(perf, k);
  }

  return { keyOfProv, keysOfProv, rotateKey, keyOf, splitRef, resolve, find, label, badAt, healthKey, exactRef, markBad, markOk, clearHealth, markLatency, perfOf };
}
