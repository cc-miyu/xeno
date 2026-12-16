// 一次快照 = 供应商元数据 + 每行状态 + 本机目录信息。
// 对 UI 是单个返回对象；对目录内部只遍历一次 pool。
export function createSnapshot(ctx) {
  return function snapshot(cfg) {
    const v = ctx.view(cfg);
    const now = Date.now();
    return {
      providers: ctx.providerRows(),
      pool: v.pool.map((m) => {
        const s = ctx.rowStatus(m, v, cfg, now);
        return {
          ref: s.ref, id: m.id, prov: m.prov, label: m.label,
          free: m.free !== false, bad: s.bad, cool: s.cool,
          usable: s.usable, checked: s.checked, caps: m.caps, tier: m.tier,
        };
      }),
      oc: ctx.ocInfo(),
    };
  };
}
