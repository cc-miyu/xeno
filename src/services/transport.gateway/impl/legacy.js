// 本机 OpenCode 老协议：直接走 /api/*，不再有云端入口或新链路降级。
export async function legacyRun(env, rt, req, h, turn) {
  const cfgNow = env.getCfg();
  const override = String(cfgNow.ocModel || "").trim();
  const mid = override ? override.replace(/^[^/]+\//, "") : rt.id;
  return env.local.legacyChat(rt.base, rt.key, Object.assign({}, req, {
    modelId: mid, providerId: rt.ocProvider, agentId: String(cfgNow.ocAgent || ""),
  }), {
    signal: turn.signal,
    onDelta: h.onDelta,
    onThink: h.onThink,
    touch: () => turn.touch(),
    sleep: (ms) => env.clock.sleep(ms),
  });
}
