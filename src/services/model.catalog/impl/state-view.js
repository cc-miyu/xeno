import { KEYED, visibleProviders } from "./providers.js";

// 目录视图：只读供应商定义、本机动态模型和配置，不另建第二套缓存。
export function createView({ o, PROVIDERS, live, holder }) {
  function providersAll(cfg) {
    const extra = ((cfg && cfg.providers) || []).map((p) => Object.assign({ custom: true }, p));
    const base = live.models
      ? PROVIDERS.map((p) => (p.id === "oc" ? Object.assign({}, p, { models: live.models }) : p))
      : PROVIDERS;
    return base.concat(extra);
  }

  function view(cfg) {
    const memo = holder.current;
    const providersArr = cfg && cfg.providers;
    // 同一个契约字段同时决定“是否显示”和“填哪把钥匙”，不再出现
    // zen/openrouter 各写一条 if。gates 是位数串，只用于 memo 比较。
    const gates = KEYED.map((p) => !!(cfg && String(cfg[p.keyField] || "").trim()));
    const gateSig = gates.map((on) => (on ? "1" : "0")).join("");
    const withOc = !!(
      cfg &&
      (String(cfg.ocKey || "").trim() ||
        (live.models && live.models.length) ||
        (cfg.ocBase && cfg.ocBase !== o.ocBase))
    );
    if (memo.cfg === cfg && memo.providers === providersArr
      && memo.gates === gateSig && memo.oc === withOc && memo.view) {
      return memo.view;
    }

    const every = providersAll(cfg);
    // 纯云端用户不该被「本机 OpenCode」占一行：本机地址还停在缺省、也没密码、
    // 服务端也没列出模型时，本地 provider 直接不出现在视图里。
    const providers = visibleProviders(every, withOc, gates);
    const pool = [];
    const byRef = new Map();
    const byId = new Map();
    const byProv = new Map();
    const allById = new Map();
    const baseOfProv = (p) => (p.dynBase && cfg && cfg[p.dynBase]) || p.base || "";

    for (const p of every) byProv.set(p.id, p);
    for (const p of every) {
      for (const m of p.models || []) {
        if (!allById.has(m.id)) allById.set(m.id, { prov: p.id, id: m.id });
      }
    }
    for (const p of providers) {
      const base = baseOfProv(p);
      for (const m of p.models || []) {
        const row = Object.assign({}, m, { prov: p.id, provName: p.name, kind: p.kind || "openai", base });
        pool.push(row);
        byRef.set(p.id + "/" + m.id, row);
        if (!byId.has(m.id)) byId.set(m.id, row);
      }
    }
    const v = { providers, pool, byRef, byId, byProv, allById };
    holder.current = { cfg, providers: providersArr, gates: gateSig, oc: withOc, view: v };
    return v;
  }

  return { providersAll, view };
}
