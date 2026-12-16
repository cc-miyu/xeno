import { fail, isMiyu } from "../../../core/index.js";
import { coerce } from "../../../lib/errors/index.js";
import { legacyRun } from "./legacy.js";

// 这些码表示「这条线这次确定不行」，重试是白等，唯一出路是换线：
//   E_QUOTA        额度见底（明确标了不可重试，但"同一个模型再试没用"不等于"换一条也没用"）
//   E_SERVICE_DOWN 本机服务没起，或内核已经关了
//   E_KEY_BAD      钥匙不对（本机是密码不对）
//   E_NO_KEY       还没填钥匙
// 以前只有 retryable 一个判据，E_QUOTA 永远进不了换线分支，于是本机额度一见底，
// 整次对话就死在那儿，池里活着的线一次都没被碰过。
const DEAD = new Set(["E_QUOTA", "E_SERVICE_DOWN", "E_KEY_BAD", "E_NO_KEY"]);
// 一次请求最多换两条线。换线本身是开销（重开请求、重放上下文），
// 池子有二十个模型时不能指望靠换线遍历完，两三步拿不到结果就该如实报错。
const SWITCH_MAX = 2;

// 以下四段原本挤在 call 的 catch 里，各自有独立的判断条件，拆出来才能一眼看懂
// 「什么情况降能力层、什么情况换入口、什么情况记坏账、什么情况退避」。

// 400 且还有可降级能力层：把这一层记下来并去掉，不算一次重试。
function degradeLayer(env, rt, err, layers) {
  if (err.status !== 400 || !layers.length) return false;
  const drop = err.layer && layers.some((l) => l.key === err.layer)
    ? err.layer
    : layers[layers.length - 1].key;
  env.setDown(rt, drop);
  const i = layers.findIndex((l) => l.key === drop);
  if (i >= 0) layers.splice(i, 1);
  return true;
}


// 同一家写了多个号时：额度见底 / 钥匙失效就换下一把再发。
// 返回换好钥匙的新 rt；没得换（只有一把 / 不是这两类错）返回 null。
// 换号不是换线：不扣换线预算、不换模型、也不算一次重试（tries 退回去）。
function rotateAccount(env, rt, cfg, last, h) {
  if (last.code !== "E_QUOTA" && last.code !== "E_KEY_BAD") return null;
  if (typeof env.catalog.rotateKey !== "function") return null;
  const nextKey = env.catalog.rotateKey(rt.prov, cfg);
  if (!nextKey || nextKey === rt.key) return null;
  if (typeof h.onRestart === "function") h.onRestart(last.code || "switch-key");
  return Object.assign({}, rt, { key: nextKey });
}

export function createCall(env, once) {
  return async function call(modelId, req, hooks) {
    const h = hooks || {};
    const cfg = env.getCfg();
    let curId = modelId;
    let rt = env.catalog.route(curId, cfg);
    if (!rt) throw fail("E_NO_KEY", { message: "这个模型不在池里：" + modelId });
    // 缺钥匙不是"这次请求失败"，是"这条线配都没配好"。
    // 但不能一出这就抛：模型选择器上只看得到名字，看不出哪条还没填钥匙，
    // 用户点了 GLM 就直接死（真机 22:46 验到的现象），池里配好的线一次都没被碰过。
    // 所以把它记成一个待换线的开场，交给下面的换线逻辑；换不到才如实报。
    let last = null;
    if (!rt.key) {
      last = fail(rt.kind === "oc" ? "E_KEY_BAD" : "E_NO_KEY", {
        message: rt.kind === "oc"
          ? "「本机密码」还没填：~/.config/opencode/service.json 里的 password"
          : "「" + rt.prov + "」还没填钥匙",
      });
    }

    const turn = req.turn || env.clock.turn({ turnMs: cfg.turnMs });
    const ownTurn = !req.turn;
    const layers = [];
    if (req.tools && req.tools.length && rt.model && rt.model.toolStream && !env.isDown(rt, "tool_stream")) layers.push({ key: "tool_stream" });
    if (req.think === "on" && rt.model && rt.model.think !== "none" && !env.isDown(rt, "thinking")) layers.push({ key: "thinking" });

    let tries = 0;
    const maxTries = Number(req.retries) >= 0 ? Number(req.retries) + 1 : 1;
    let altTried = false;
    const triedList = [curId];
    // 换线预算与重试预算是两笔账。
    // 重试回答"同一个模型再发一次有没有用"，换线回答"这条线废了、池里还有没有活的"。
    // 以前只有一笔账（retryable），于是 E_QUOTA 这种"明确不可重试"的码
    // 永远不会去碰池里的备用线，只能干等——本机额度见底时整次对话就死在那儿。
    let switchLeft = SWITCH_MAX;
    // 换到池里下一条线；返回 true 表示已换好，可以继续发。
    // 换线等于开一次新请求：上一轮吐过的半截必须先撤掉，否则会和完整回答拼在一起。
    // 这里不扣重试次数——重试和换线是两笔账，混在一起记就会出现
    // "额度见底了却还在同一个模型上重试"这种白等。
    function switchAway() {
      if (switchLeft <= 0) return false;
      const alt = env.catalog.next(cfg, triedList, !!(req.tools && req.tools.length));
      if (!alt || alt === curId) return false;
      const nextRt = env.catalog.route(alt, cfg);
      if (!nextRt) return false;
      switchLeft -= 1;
      if (typeof h.onRestart === "function") h.onRestart((last && last.code) || "switch");
      curId = alt;
      rt = nextRt;
      triedList.push(alt);
      tries = Math.max(0, tries - 1);
      return true;
    }
    try {
      // 开场就缺钥匙：先换一条配好的线；一条都换不到，再把这条缺钥匙的原话抛出去。
      if (last && !switchAway()) throw last;
      while (tries < maxTries) {
        tries += 1;
        try {
          // 本机 OpenCode 只剩老协议：不碰 /chat/completions，也不做能力层降级。
          const got = rt.kind === "oc"
            ? await legacyRun(env, rt, req, h, turn)
            : await once(env, rt, req, layers, h, turn);
          env.catalog.markOk(curId, cfg);
          return got;
        } catch (e) {
          last = isMiyu(e) ? e : coerce(e);
          if (rt.kind !== "oc" && degradeLayer(env, rt, last, layers)) { tries -= 1; continue; }
          // 同家备用入口：线路/边缘节点挂了不代表整家模型都挂了，换 base 再来一次。
          if (!altTried && rt.alt && rt.alt !== rt.base
            && (last.code === "E_NET" || last.code === "E_TIMEOUT")) {
            altTried = true;
            rt = Object.assign({}, rt, { base: String(rt.alt), alt: "" });
            tries = Math.max(0, tries - 1);
            continue;
          }
          // 号见底 → 换同一家的下一把钥匙再发（见 rotateAccount）。
          const nextRt = rotateAccount(env, rt, cfg, last, h);
          if (nextRt) { rt = nextRt; tries = Math.max(0, tries - 1); continue; }
          // 坏账记在「这一次失败的模型」头上；400 降级与换入口不是模型的错，所以放在它们后面。
          const heat = env.catalog.heatOf(last);
          if (heat > 0) env.catalog.markBad(curId, heat, cfg);
          // 这条线已经确定不行：重试等于白等，唯一出路是换线。
          if (DEAD.has(last.code)) {
            if (switchAway()) continue;
            throw last;
          }
          if (last.retryable && tries < maxTries) {
            // 重试是新的请求：如果上一轮已经吐过正文，先让调度层把半截撤掉，
            // 避免“半 + 完整回答”拼在一起。首字前重试没有正文，回调是空操作。
            if (typeof h.onRestart === "function") h.onRestart(last.code || "retry");
            const alt = env.catalog.next(cfg, triedList, !!(req.tools && req.tools.length));
            const switched = !!alt && alt !== curId;
            if (switched) {
              const r2 = env.catalog.route(alt, cfg);
              if (r2) { curId = alt; rt = r2; }
            }
            triedList.push(curId);
            if (!switched) {
              // 备用线换成功就立刻发，不拿主线的 Retry-After 干等；上限 8s。
              const base = Math.min(8000, Number(last.retryAfterMs) > 0 ? Number(last.retryAfterMs) : 1000);
              if (base > 0) await env.clock.sleep(Math.min(8000, base + Math.floor(Math.random() * 220)));
            }
            continue;
          }
          // 重试预算用完，但池里可能还有活着的线：走一次换线，比直接报死强。
          if (switchAway()) continue;
          throw last;
        }
      }
      throw last || fail("E_INTERNAL", { message: "没有发起请求" });
    } catch (e) {
      const err = isMiyu(e) ? e : coerce(e);
      if (env.log) env.log.warn("model call failed", { model: curId, code: err.code, status: err.status });
      throw err;
    } finally {
      if (ownTurn) turn.close();
    }
  };
}
