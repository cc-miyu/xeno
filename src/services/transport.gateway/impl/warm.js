import { isMiyu, nowMs as now } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";

const finger = (text) => {
  let h = 0x811c9dc5;
  const s = String(text || "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(36);
};

// 输入停顿预热只发 1 个 token，目的是把 system/tools 前缀送进上游缓存。
// 同一前缀 60 秒内复用同一个在途 Promise；22.0 从 30 秒延长，让用户
// 停下来想一会儿再发时，连接和前缀缓存仍然热着。
export function createWarm(env, once) {
  const WARM = new Map();
  const WARM_TTL = 60000;
  const WARM_MAX = 32;

  return async function warm(modelId, req) {
    const cfg = env.getCfg();
    const rt = env.catalog.route(modelId, cfg);
    if (!rt) return { ok: false, code: "E_NO_KEY", message: "这个模型不在池里：" + modelId };
    if (!rt.key && rt.kind !== "oc") return { ok: false, code: "E_NO_KEY", message: "「" + rt.prov + "」还没填钥匙" };
    if (rt.kind === "oc" && !rt.key) return { ok: false, code: "E_KEY_BAD", message: "本机密码还没填" };
    const messages = Array.isArray(req && req.messages) ? req.messages : [];
    if (!messages.length) return { ok: false, code: "E_TOOL_ARGS", message: "预热缺 messages" };
    // 预热 key 必须覆盖整段稳定前缀和工具定义；只看第一段 content 的哈希，
    // 同长度但中间不同的 system 会撞车。finger 一次只算 1 个 system，成本很低。
    const sig = messages.map((m) => String((m && m.role) || "") + ":" + String((m && m.content) || "")).join("\u0001")
      + "\u0002" + JSON.stringify((req && req.tools) || []);
    const key = [modelId, String((req && req.cacheKey) || ""), String(messages.length), finger(sig), finger(String(rt.base || ""))].join("|");
    const old = WARM.get(key);
    if (old && old.at + WARM_TTL > Date.now()) return old.p;
    if (old) WARM.delete(key);
    while (WARM.size >= WARM_MAX) {
      const oldest = WARM.keys().next();
      if (oldest.done) break;
      WARM.delete(oldest.value);
    }
    const turn = env.clock.turn({ turnMs: 9000 });
    const p = (async () => {
      const t0 = now();
      try {
        const got = await once(env, rt, Object.assign({}, req, {
          __warm: true,
          messages, maxTokens: 1, think: "off", retries: 0, firstByteMs: 8000, requestMs: 8000,
        }), [], { onDelta() {}, onThink() {}, onTool() {} }, turn, 0);
        return {
          ok: true, model: modelId, ms: Math.round(got.ms || (now() - t0)),
          ttft: Math.round(got.ttft || 0), cached: got.cached || 0,
        };
      } catch (e) {
        const err = isMiyu(e) ? e : coerce(e);
        return { ok: false, code: err.code || "E_NET", message: String(err.message || "预热失败").slice(0, 120) };
      } finally {
        turn.close();
      }
    })();
    WARM.set(key, { at: Date.now(), p });
    const out = await p;
    if (!out.ok) WARM.delete(key);
    return out;
  };
}
