import { effectAllowed } from "../../../lib/tools/index.js";

// 路由计划：只回答“这一轮哪些工具是可执行的”。
// 不再用正则猜用户想干嘛——候选就是契约里的全部动词，顺序也不打分。
// 真正的限制落在执行器的 effect 表和隐私确认上：那两处是静态表，
// 可审、可测；正则猜意图在 44 条真实句式上判错 34%，不该再当闸门用。
export function planRoute(cfg, registry) {
  const toolsOfVerbs = registry && typeof registry.toolsOfVerbs === "function" ? registry.toolsOfVerbs : null;
  const baseSet = Array.isArray(registry && registry.BASE_SET) ? registry.BASE_SET : [];
  const verbs = Array.isArray(registry && registry.ALL_VERBS) ? registry.ALL_VERBS : [];
  const mode = cfg && cfg.toolMode === "off" ? "chat" : "act";
  const effectOf = typeof registry.effectOf === "function" ? registry.effectOf : null;
  const toolOf = typeof registry.toolOf === "function" ? registry.toolOf : null;
  const executable = verbs.filter((verb) => {
    const names = toolsOfVerbs ? toolsOfVerbs([verb]) : [];
    return names.every((name) => {
      const def = toolOf ? toolOf(name) : null;
      const effect = effectOf ? effectOf(name, {}, def) : (def && def.effect) || "";
      return effectAllowed(mode, name, effect);
    });
  });
  const allowed = toolsOfVerbs ? toolsOfVerbs(executable) : [];
  return {
    commands: executable,
    allowVerbs: executable,
    strict: false,
    allowed: mode === "chat" ? [] : (allowed.length ? allowed : baseSet.slice()),
    why: "toolMode=" + ((cfg && cfg.toolMode) || "auto") + "; 全量 " + verbs.length + " 个动词; 闸门=effect 表 + 隐私确认",
  };
}