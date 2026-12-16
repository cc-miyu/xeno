export function createPick(ctx) {
  const scoreCache = new WeakMap();

  function scoreOf(m) {
    const hit = scoreCache.get(m);
    if (hit !== undefined) return hit;
    let n = 0;
    if (m.tier === "main") n -= 4;
    if (m.tier === "vision") n -= 2;
    if (/-free$/.test(m.id)) n += 3;
    if (m.think === "force") n += 1;
    if (m.kind === "oc") n -= 1;
    scoreCache.set(m, n);
    return n;
  }

  const byScore = (a, b) => scoreOf(a) - scoreOf(b);

  function candidates(cfg, v, needTools) {
    const cap = needTools ? "tools" : "chat";
    const laneList = (cfg && cfg.lanes) || [];
    // 旧配置里残留的 lane 解析不到时，退回所有有钥匙的模型，保存时再改写 lane。
    const laneSet = ctx.laneSetOf(laneList, v);
    const useLanes = laneList.length > 0 && v.pool.some((m) => laneSet.has(m.prov + "/" + m.id));
    const out = [];
    for (const m of v.pool) {
      const ref = m.prov + "/" + m.id;
      if (!m.caps.includes(cap)) continue;
      if (useLanes && !laneSet.has(ref)) continue;
      if (m.kind !== "oc" && !ctx.keyOf(m.prov, cfg)) continue;
      if (ctx.badAt(ref)) continue;
      out.push(m);
    }
    return out;
  }

  function speedOf(m, cfg) {
    const p = ctx.perfOf(m.prov + "/" + m.id, cfg);
    // 没实测过的线按档位给保守估值：旗舰（main）默认排在最久的一档，
    // 速度档先上；一旦有实测，下面的真实 TTFT 立即覆盖估值。
    if (!p.n) {
      const base = m.tier === "main" ? 30 : (m.tier === "vision" ? 24 : 16);
      return base - (m.kind === "oc" ? 1 : 0);
    }
    return p.ttft / 100 + (p.tps > 0 ? 40 / p.tps : 20) - (m.tier === "main" ? 2 : 0);
  }

  // 选择只依赖当前配置、健康与实测；不另存 1 秒缓存，避免“刚冷却又被旧结果挡住”。
  function pick(cfg, needTools) {
    const v = ctx.view(cfg);
    // 用户设了主模型就先用它；以前这里完全忽略 mainModel，UI 里选了也白选。
    const want = String((cfg && cfg.mainModel) || "").trim();
    let ref = null;
    if (want) {
      const m = ctx.resolve(want, v);
      const lanes = (cfg && cfg.lanes) || [];
      if (m && ctx.inLanes(m, lanes, v) && (m.kind === "oc" || ctx.keyOf(m.prov, cfg))
        && m.caps.includes(needTools ? "tools" : "chat")
        && !ctx.badAt(m.prov + "/" + m.id)) {
        ref = m.prov + "/" + m.id;
      }
    }
    if (ref == null) {
      const alive = candidates(cfg, v, needTools);
      // 免费池里“静态分高”不等于“排得快”。有实测 TTFT 的线按速度排，
      // 没测过的仍用默认估值；这样主模型会从排队最久的旗舰往快线漂，
      // 但不会因为一次抖动就把用户手选的 mainModel 换掉。
      const best = alive.length ? alive.sort((a, b) => speedOf(a, cfg) - speedOf(b, cfg))[0] : null;
      ref = best ? best.prov + "/" + best.id : null;
    }
    return ref;
  }

  // 识屏专用：只挑真正带视觉能力的云端模型。
  // 先尊重用户勾选的 lanes；一个视觉模型都没勾时，再从有钥匙的视觉模型里兜底。
  function visionCandidates(cfg, limit) {
    const v = ctx.view(cfg);
    const base = v.pool
      .filter((m) => m.caps.includes("vision"))
      .filter((m) => m.kind !== "oc" && !!ctx.keyOf(m.prov, cfg))
      .filter((m) => !ctx.badAt(m.prov + "/" + m.id));
    const lanes = (cfg && cfg.lanes) || [];
    const inside = base.filter((m) => ctx.inLanes(m, lanes, v));
    const rows = (inside.length ? inside : base).sort(byScore);
    return rows.map((m) => m.prov + "/" + m.id).slice(0, Math.max(1, Number(limit) || 1));
  }

  function candidateSet(cfg, mode, primary, limit) {
    const limitN = Math.max(1, Number(limit) || 1);
    const v = ctx.view(cfg), alive = candidates(cfg, v, mode === "tools");
    const rows = alive.sort((a, b) => speedOf(a, cfg) - speedOf(b, cfg)), out = [];
    const first = primary ? ctx.resolve(primary, v) : null;
    if (first && rows.includes(first)) out.push(first.prov + "/" + first.id);
    const add = (x) => {
      const ref = x.prov + "/" + x.id;
      if (out.includes(ref)) return false;
      out.push(ref);
      return out.length >= limitN;
    };
    for (const x of rows) if (x.prov !== (first ? first.prov : "") && add(x)) break;
    for (const x of rows) if (add(x)) break;
    return out.slice(0, limitN);
  }

  function next(cfg, tried, needTools) {
    const v = ctx.view(cfg);
    const set = new Set((tried || []).map((x) => ctx.healthKey(x, cfg)));
    const alive = candidates(cfg, v, needTools).filter((m) => !set.has(m.prov + "/" + m.id));
    if (!alive.length) return null;
    const ranked = alive.sort(byScore);
    const lastRef = String((tried || [])[tried.length - 1] || "");
    const lastProv = lastRef.includes("/") ? lastRef.slice(0, lastRef.indexOf("/")) : "";
    const cross = lastProv ? ranked.find((m) => m.prov !== lastProv) : null;
    const best = cross || ranked[0];
    return best ? best.prov + "/" + best.id : null;
  }

  return { scoreOf, byScore, candidates, pick, visionCandidates, candidateSet, next, speedOf };
}
