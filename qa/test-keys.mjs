// 多号轮换（#73）：公共免费池是按号算额度的，一个号用完换下一个号，不换线、不换模型。
// 这里钉住四件事：钥匙串怎么拆、配置怎么存、route 给的是"当前号"、网关见底时真的换号重发。
import assert from "node:assert/strict";
import { fail } from "../src/core/index.js";
import { keyList } from "../src/services/model.catalog/impl/resolve.js";
import { createCatalog } from "../src/services/model.catalog/impl/catalog.js";
import { coerceConfig } from "../src/services/store.config/impl/config.js";
import { createCall } from "../src/services/transport.gateway/impl/call.js";

let pass = 0;
let failCount = 0;
const ok = (name, fn) => {
  try {
    fn();
    pass += 1;
    console.log("  ✓ " + name);
  } catch (e) {
    failCount += 1;
    console.log("  ✗ " + name + " —— " + ((e && e.message) || e));
  }
};

// 1. 钥匙串怎么拆：换行 / 空格 / 逗号 / 分号 / 竖线都算分隔，重复的去掉。
ok("换行分隔的两把钥匙拆成两把", () => assert.deepEqual(keyList("k1\nk2"), ["k1", "k2"]));
ok("空格 + 逗号 + 分号都认", () => assert.deepEqual(keyList(" k1 , k2; k3 "), ["k1", "k2", "k3"]));
ok("重复号只留一把", () => assert.deepEqual(keyList("k1,k1,k2"), ["k1", "k2"]));
ok("空串得到空表", () => assert.deepEqual(keyList("  "), []));

// 2. 配置清洗：不能把两把钥匙粘成一把（旧实现在这一步就毁了）。
ok("配置里换行分隔的多号存成逗号串", () => assert.equal(coerceConfig({ zenKey: "k1\nk2" }).zenKey, "k1,k2"));
ok("配置里去重", () => assert.equal(coerceConfig({ zenKey: "k1,k1 , k2" }).zenKey, "k1,k2"));
ok("单把钥匙原样保留", () => assert.equal(coerceConfig({ key: "sk-abc" }).key, "sk-abc"));

// 3. route 给的是「当前号」，rotateKey 走下一把，转一圈回来。
{
  const cat = createCatalog({ endpoint: "https://x/paas/v4", ocBase: "http://127.0.0.1:49375" });
  const cfg = { zenKey: "k1,k2,k3", providers: [], lanes: [] };
  ok("一开始用第一把", () => assert.equal(cat.route("zen/big-pickle", cfg).key, "k1"));
  ok("同一把钥匙下 route 稳定（不会被读一次变一次）", () => assert.equal(cat.route("zen/big-pickle", cfg).key, "k1"));
  ok("rotateKey 之后 route 换成第二把", () => {
    assert.equal(cat.rotateKey("zen", cfg), "k2");
    assert.equal(cat.route("zen/big-pickle", cfg).key, "k2");
  });
  ok("转到最后一把再转回第一把", () => {
    assert.equal(cat.rotateKey("zen", cfg), "k3");
    assert.equal(cat.rotateKey("zen", cfg), "k1");
    assert.equal(cat.route("zen/big-pickle", cfg).key, "k1");
  });
  ok("只有一把钥匙时 rotateKey 返回空（没得换）", () => {
    const one = createCatalog({ endpoint: "https://x/paas/v4", ocBase: "http://127.0.0.1:49375" });
    assert.equal(one.rotateKey("zen", { zenKey: "only", providers: [], lanes: [] }), "");
  });
}

// 4. 网关：第一把钥匙额度见底 → 自动换第二把再发，且成功了要返回结果。
{
  const turn = () => ({ signal: {}, touch() {}, close() {} });
  const seen = [];
  const rtOf = (key) => ({ id: "big-pickle", prov: "zen", kind: "openai", key, base: "https://x", model: { toolStream: false, think: "none" } });
  // catalog 桩：只此一家，两把钥匙；rotateKey 与真实实现同义。
  const keys = ["k1", "k2"];
  let at = 0;
  const env = {
    getCfg: () => ({ turnMs: 1000, retries: 0 }),
    local: { legacyChat: async () => { throw fail("E_NET", {}); } },
    clock: { turn, sleep: async () => {} },
    isDown: () => false,
    setDown: () => {},
    log: { warn() {}, info() {}, debug() {} },
    catalog: {
      route: () => rtOf(keys[at]),
      rotateKey: () => {
        if (keys.length < 2) return "";
        at = (at + 1) % keys.length;
        return keys[at];
      },
      markOk() {}, markBad() {}, heatOf: () => 0, next: () => null,
    },
  };
  const once = async (e, rt) => {
    seen.push(rt.key);
    if (seen.length === 1) throw fail("E_QUOTA", { message: "这个号今天的免费额度用完了" });
    return { text: "第二把钥匙答的" };
  };
  const got = await createCall(env, once)("zen/big-pickle", { turn: turn(), retries: 0 }).catch((e) => ({ err: e }));
  ok("额度见底：换了第二把钥匙并重新发出", () => assert.deepEqual(seen, ["k1", "k2"]));
  ok("额度见底：拿到第二把钥匙的结果", () => assert.equal(got && got.text, "第二把钥匙答的"));
  ok("额度见底：没被当成换线（模型没变）", () => assert.ok(!got.err, "却报 " + (got.err && got.err.code)));
}

// 5. 只有一把钥匙、后面也没别的线：如实报 E_QUOTA，不能说"换号成功"。
{
  const turn = () => ({ signal: {}, touch() {}, close() {} });
  let rotated = 0;
  const env = {
    getCfg: () => ({ turnMs: 1000, retries: 0 }),
    local: { legacyChat: async () => { throw fail("E_NET", {}); } },
    clock: { turn, sleep: async () => {} },
    isDown: () => false,
    setDown: () => {},
    log: { warn() {}, info() {}, debug() {} },
    catalog: {
      route: () => ({ id: "big-pickle", prov: "zen", kind: "openai", key: "only", base: "https://x", model: { toolStream: false, think: "none" } }),
      rotateKey: () => { rotated += 1; return ""; },
      markOk() {}, markBad() {}, heatOf: () => 0, next: () => null,
    },
  };
  const once = async () => { throw fail("E_QUOTA", { message: "额度用完了" }); };
  const got = await createCall(env, once)("zen/big-pickle", { turn: turn(), retries: 0 }).catch((e) => ({ err: e }));
  ok("单号见底：没号可换就如实报 E_QUOTA", () => assert.equal(got.err && got.err.code, "E_QUOTA"));
  ok("单号见底：问过 rotateKey 但没拿到新号", () => assert.equal(rotated, 1));
}

console.log("\n" + pass + " 过 " + failCount + " 不过");
if (failCount) process.exit(1);