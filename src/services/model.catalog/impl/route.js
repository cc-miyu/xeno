export function createRoute(ctx) {
  let laneMemo = { lanes: undefined, v: null, set: null };

  function route(modelId, cfg) {
    const v = ctx.view(cfg);
    const p0 = ctx.resolve(modelId, v);
    if (!p0) return null;
    const p = v.byProv.get(p0.prov) || null;
    const base = p0.base;
    const kind = p0.kind || (/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(String(base)) ? "oc" : "openai");
    return {
      id: p0.id,
      prov: p0.prov,
      kind,
      key: ctx.keyOfProv(p, cfg),
      base,
      alt: p && p.alt,
      ocProvider: (p && p.ocProvider) || "",
      cacheKey: !!(p && p.cacheKey),
      streamUsage: !!(p && p.streamUsage),
      thinking: !!(p && p.thinking),
      force: !!(p && p.force),
      compact: !!(p && p.compact),
      model: p0,
    };
  }

  function laneRefs(lanes, v) {
    const out = new Set();
    for (const l of lanes || []) {
      const s = String(l || "").trim();
      if (!s) continue;
      if (s.includes("/")) out.add(s);
      else {
        const first = v.byId.get(s);
        if (first) out.add(first.prov + "/" + first.id);
      }
    }
    return out;
  }

  function laneSetOf(lanes, v) {
    if (!lanes || !lanes.length) return null;
    if (laneMemo.lanes === lanes && laneMemo.v === v) return laneMemo.set;
    const set = laneRefs(lanes, v);
    laneMemo = { lanes, v, set };
    return set;
  }

  function inLanes(row, lanes, v, set) {
    if (!lanes || !lanes.length) return true;
    return (set || laneSetOf(lanes, v)).has(row.prov + "/" + row.id);
  }

  // 状态页一次算完：同一行的 lane、钥匙、冷却只取一次。
  // 旧路径每行分别调 isBad/cooldownLeft/usable/checked，等于把 view、resolve、
  // laneSet 和时钟重复走四遍；模型越多，重复越明显。
  function rowStatus(m, v, cfg, now) {
    const ref = m.prov + "/" + m.id;
    const lanes = (cfg && cfg.lanes) || [];
    const inside = inLanes(m, lanes, v);
    const until = ctx.health.get(ref) || 0;
    const cool = until > now ? until - now : 0;
    return {
      ref,
      bad: cool > 0,
      cool,
      usable: inside && (m.kind === "oc" || !!ctx.keyOf(m.prov, cfg)) && cool === 0,
      checked: inside,
    };
  }

  function usable(modelId, cfg) {
    const v = ctx.view(cfg);
    const m = ctx.resolve(modelId, v);
    return m ? rowStatus(m, v, cfg, Date.now()).usable : false;
  }

  function pruneLanes(cfg, lanes) {
    const v = ctx.view(cfg);
    const list = lanes || [];
    // 能解析、且真的有钥匙（本机 provider 例外）才算一条能用的线。
    // 只判断「存在」会把没填 key 的模型留在池里，保存看着成功、发消息必然 E_NO_KEY。
    const keep = [];
    const dropped = [];
    for (const l of list) {
      const m = ctx.resolve(l, v);
      if (m && (m.kind === "oc" || !!ctx.keyOf(m.prov, cfg))) keep.push(l);
      else dropped.push(l);
    }
    if (!dropped.length) return { lanes: list, dropped: [], auto: "" };
    if (keep.length) return { lanes: keep, dropped, auto: "" };
    // 纯云端用户没有本机模型：先在本机池兜底，再退到有钥匙的云端池。
    // 以前只在本机 oc 里找，云端用户会被清成空 lanes，随后保存报「一个模型都没勾」。
    const local = v.pool
      .filter((m) => m.kind === "oc" && m.caps.includes("chat"))
      .sort((a, b) => (/-free$/.test(a.id) ? 1 : 0) - (/-free$/.test(b.id) ? 1 : 0))[0];
    // 云端兜底优先「非旗舰 + 带工具」：旗舰（main）往往在免费档排队最严重，
    // 4.7-flash 这种默认上去反而像卡死；glm-4.5-flash / deepseek-free 更适合当第一路。
    const cloud = v.pool
      .filter((m) => m.kind !== "oc" && m.caps.includes("chat") && !!ctx.keyOf(m.prov, cfg))
      .sort((a, b) => {
        const am = a.tier === "main" ? 1 : 0;
        const bm = b.tier === "main" ? 1 : 0;
        if (am !== bm) return am - bm;
        const at = a.caps.includes("tools") ? 0 : 1;
        const bt = b.caps.includes("tools") ? 0 : 1;
        return at - bt;
      })[0];
    const first = local || cloud;
    const auto = first ? first.prov + "/" + first.id : "";
    return { lanes: auto ? [auto] : [], dropped, auto };
  }

  return { route, laneRefs, laneSetOf, inLanes, rowStatus, usable, pruneLanes };
}
