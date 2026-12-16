// 32 位 FNV-1a：只用来做稳定缓存命名，不进任何安全判断。
function cacheKeyOf(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return "miyu-" + h.toString(36);
}

export function createPrepare({ catalog, prompt, registry }) {
  // 同一条模型线、同一份配置的准备结果只算一次；预热和发送共用。
  // 配置对象不可变；oc/ 动态目录不缓存，避免服务端模型列表刷新后拿到旧路由。
  const prepareMemo = new WeakMap();

  return function prepare(cfg, modelId, needTools) {
    const key = String(modelId) + "|" + (needTools ? "1" : "0");
    const cacheable = cfg && typeof cfg === "object" && !String(modelId).startsWith("oc/");
    if (cacheable) {
      const by = prepareMemo.get(cfg);
      const hit = by && by.get(key);
      if (hit) return hit;
    }
    const rt = catalog.route(modelId, cfg);
    const caps = (rt && rt.model && rt.model.caps) || [];
    // kind === "oc" 是执行层的硬保证：本机 OpenCode 走 legacy 文本协议，
    // 即使哪份模型声明里误写了 tools 也不能发工具定义。caps 只描述模型能力，
    // 协议支持与否由这里判，两层都要成立。
    const supportsTools = rt && rt.kind !== "oc" && caps.includes("tools");
    const withTools = needTools && !!supportsTools;
    const useProtocol = needTools && !withTools;
    const mode = withTools ? "tools" : "chat";
    const sys = prompt.systemPrompt(cfg, withTools, useProtocol, registry, !!(rt && rt.compact && withTools));
    const tools = withTools ? registry.toolDefs(prompt.toolSetOf(cfg, registry)) : [];
    const cacheKey = cacheKeyOf(sys + "|" + mode + "|" + tools.map((t) => t.function && t.function.name).join(","));
    const out = { withTools, useProtocol, sys, mode, tools, cacheKey, compact: !!(rt && rt.compact && withTools), toolForce: !!(rt && rt.force) };
    if (cacheable) {
      let by = prepareMemo.get(cfg);
      if (!by) { by = new Map(); prepareMemo.set(cfg, by); }
      if (by.size >= 64) by.clear();
      by.set(key, out);
    }
    return out;
  };
}

// 输入停顿时的缓存预热：只返回稳定前缀，不碰网络、不写状态，预热失败不影响发送。
export function createWarmPlan({ getCfg, catalog, intent, commandLine, prepare }) {
  return function warmPlan(text, preferred) {
    const cfg = getCfg();
    if (cfg.prewarm === false) return null;
    if (commandLine(text)) return null;
    const want = String(preferred || "").trim();
    if (want && !catalog.usable(want, cfg)) return null;
    const needTools = !!(cfg && cfg.toolMode !== "off");
    let modelId = want || catalog.pick(cfg, needTools);
    if (!modelId) modelId = catalog.pick(cfg, false);
    if (!modelId) return null;
    const prep = prepare(cfg, modelId, needTools);
    const { sys, mode } = prep;
    // 只预热真正会先跑的那条线。备用线由调度器在需要时再起，
    // 不为它多打一条 1-token 请求；免费池的队列比“备用线冷启动”更贵。
    const models = catalog.candidateSet(cfg, mode, modelId, 1);
    // 稳定前缀只放 system + 固定预热占位，不放当前草稿：
    // 每敲几个字就换一个 user 内容，会让每次停顿都变成一条新的上游请求，
    // 队列反而更长。system/tools 才是在同一配置下可复用的缓存前缀。
    const messages = [{ role: "system", content: sys }, { role: "user", content: "【预热】" }];
    return { model: modelId, models: models.length ? models : [modelId], messages, tools: prep.tools, cacheKey: prep.cacheKey, mode: prep.mode };
  };
}
