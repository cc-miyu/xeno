import { readPanelCache, writePanelCache } from "./panel-cache.js";

// 本机 OpenCode 晚于扩展起来时，后台那条 health 会一直挂着上一条失败：
// background 只 boot 一次，之后没有第二个时机再去同步模型列表。
// 侧栏每次连上补一枪。
//
// 这里原来是一个模块级时间戳（60 秒内不重复补枪）。那个写法有两个毛病：
//   1. 它让"重试"变成所有调用方共享的一个状态：一次失败会把后来真正的新失败也挡在门外；
//   2. 被挡住的那次是静默的，用户只看到红条一直挂着，不知道为什么不再试。
// 现在改成按"失败签名"去重：同一个失败只补一枪，不同失败立刻可以补。
// 状态活在 boot 实例里，不挂在模块上；补枪失败走 errBox，不再无声。

export function createPanelBoot(opts) {
  const o = opts;
  let warmedKey = "";
  const retried = new Set();

  const warmAll = (state) => {
    if (!state || !state.cfg) return;
    const usable = (state.pool || []).filter((p) => p.usable).map((p) => p.ref);
    const refs = Array.from(new Set([...(state.cfg.lanes || []), ...usable])).slice(0, 12);
    if (!refs.length) return;
    const key = refs.join("|");
    if (key === warmedKey) return;
    warmedKey = key;
    o.client.request("warm", { models: refs }, 8000).catch((e) => {
      retried.add("warm:" + ((e && e.code) || "unknown"));
    });
  };

  // 成功就刷掉顶栏那条红条，失败就让它继续挂着——不弹窗、不打断，但要有痕迹。
  const retryOcIfDown = (state) => {
    const bad = state && state.health && state.health.lastError;
    if (!bad || bad.stage !== "oc") return;
    const sig = [bad.code || "", bad.stage || "", String(bad.message || "").slice(0, 80)].join("|");
    if (retried.has(sig)) return;
    retried.add(sig);
    o.client.request("ocModels", {}, 9000)
      .then((r) => (r && r.ok ? o.client.request("state", {}, 8000) : null))
      .then((s) => {
        if (!s) return;
        o.onState(s, true);
        o.fillModels(s);
        writePanelCache(o.win, o.version, s);
        warmAll(s);
      })
      .catch((e) => {
        o.errBox((e && e.code) || "E_INTERNAL", "本机服务重连失败：" + ((e && e.message) || e));
      });
  };

  const cached = readPanelCache(o.win, o.version);
  if (cached) {
    o.onState(cached, false);
    o.fillModels(cached);
    warmAll(cached);
  }

  return async function boot() {
    try {
      const state = await o.client.request("state", {}, 8000);
      o.onState(state, true);
      o.fillModels(state);
      writePanelCache(o.win, o.version, state);
      if (!state.cfg.lanes || !state.cfg.lanes.length) {
        o.toast("还没勾模型，去设置里勾一个能用的（云端记得先填钥匙）");
      }
      warmAll(state);
      retryOcIfDown(state);
    } catch (e) {
      o.errBox(e.code, "连不上后台：" + (e.message || e));
    }
  };
}
