// 换线：一条线确定废了，池里还有活的就得用上。
// 以前本机线路（oc）在 call 里提前 return，连循环都没进——
// 它一失败，整次对话就死，哪怕池里智谱/讯飞的钥匙都是好的。
import assert from "node:assert/strict";
import { fail } from "../src/core/index.js";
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

const OC = { id: "big-pickle", prov: "oc", kind: "oc", key: "pw", base: "http://127.0.0.1:49375", model: { toolStream: false, think: "none" } };
const ZP = { id: "glm-4.7-flash", prov: "zhipu", kind: "openai", key: "k2", base: "https://x", model: { toolStream: false, think: "none" } };

const turn = () => ({ signal: {}, touch() {}, close() {} });

// env 桩：只保留 call 真正会碰到的那几个口子。
function mkEnv(opt) {
  const o = opt || {};
  const calls = { legacy: 0, once: [], slept: 0 };
  const env = {
    getCfg: () => ({ turnMs: 1000, retries: 0 }),
    local: {
      legacyChat: async () => {
        calls.legacy += 1;
        throw o.ocErr || fail("E_QUOTA", { message: "免费额度用完了" });
      },
    },
    clock: {
      turn,
      sleep: async () => {
        calls.slept += 1;
      },
    },
    isDown: () => false,
    setDown: () => {},
    log: { warn() {}, info() {}, debug() {} },
    catalog: {
      route: (id) => (id === "big-pickle" || id === "oc/big-pickle" ? OC : id === "zhipu/glm-4.7-flash" ? ZP : null),
      markOk() {},
      markBad() {},
      heatOf: () => 0,
      next: () => o.next || null,
    },
  };
  return { env, calls };
}

const once = (rec) => async (env, rt) => {
  rec.push(rt.prov + "/" + rt.id);
  if (rt.prov === "zhipu") return { text: "备用线答的" };
  throw fail("E_NET", { message: "不该走到这" });
};

const req = () => ({ turn: turn(), retries: 0 });

// 1. 本机额度见底，池里有备用线：必须换过去，而不是整次失败。
{
  const { env } = mkEnv({ next: "zhipu/glm-4.7-flash" });
  const rec = [];
  const call = createCall(env, once(rec));
  const got = await call("big-pickle", req()).catch((e) => ({ err: e }));
  ok("本机额度见底：换到备用线并拿到结果", () => assert.equal(got && got.text, "备用线答的"));
  ok("本机额度见底：备用线确实被调用一次", () => assert.deepEqual(rec, ["zhipu/glm-4.7-flash"]));
}

// 2. 本机服务没起（E_SERVICE_DOWN）同样要换线——它比额度更常见。
{
  const { env } = mkEnv({
    next: "zhipu/glm-4.7-flash",
    ocErr: fail("E_SERVICE_DOWN", { message: "连不上本机服务" }),
  });
  const rec = [];
  const got = await createCall(env, once(rec))("big-pickle", req()).catch((e) => ({ err: e }));
  ok("本机服务没起：也换线", () => assert.equal(got && got.text, "备用线答的"));
}

// 3. 只有一条线：如实报错，不许假装有结果。
{
  const { env } = mkEnv({ next: null });
  const rec = [];
  const got = await createCall(env, once(rec))("big-pickle", req()).catch((e) => ({ err: e }));
  ok("没有备用线：报 E_QUOTA，不吞", () => assert.equal(got && got.err && got.err.code, "E_QUOTA"));
  ok("没有备用线：原来的报错信息保留", () => assert.match(String(got.err.message), /额度/));
}

// 4. 备用线也不行：换线预算用完就停，不能无限换。
{
  let hops = 0;
  const { env } = mkEnv({
    next: () => {
      hops += 1;
      return hops > 10 ? null : "zhipu/glm-4.7-flash";
    },
  });
  const rec = [];
  const got = await createCall(env, once(rec))("big-pickle", req()).catch((e) => ({ err: e }));
  ok("换线有上限：最多两次", () => assert.ok(rec.length <= 2, "实际换了 " + rec.length + " 次"));
  ok("换线失败：抛出而不是空转", () => assert.ok(got && got.err));
}

// 5. 本机线路正常时不许碰别的线（不能被新逻辑误伤）。
{
  const { env, calls } = mkEnv({ next: "zhipu/glm-4.7-flash" });
  env.local.legacyChat = async () => {
    calls.legacy += 1;
    return { text: "本机答的" };
  };
  const rec = [];
  const got = await createCall(env, once(rec))("big-pickle", req());
  ok("本机正常：直接返回，不换线", () => assert.equal(got.text, "本机答的"));
  ok("本机正常：没调用别的线", () => assert.deepEqual(rec, []));
}

// 6. 选中的模型没填钥匙：池里有配好的线就该换过去。
// 真机 22:46 的现场：模型选择器上点的是 GLM-4.7-Flash，回执直接 E_NO_KEY「没有可用的模型」，
// 而其实本机那条线是配好的——用户看不出哪条没填钥匙，代码也不该让他自己去找。
{
  const { env } = mkEnv({ next: "zhipu/glm-4.7-flash" });
  env.catalog.route = (id) =>
    id === "glm-nokey"
      ? { id: "glm-4.7-flash", prov: "zhipu", kind: "openai", key: "", base: "https://x", model: {} }
      : id === "zhipu/glm-4.7-flash"
        ? ZP
        : null;
  const rec = [];
  const got = await createCall(env, once(rec))("glm-nokey", req()).catch((e) => ({ err: e }));
  ok("模型没填钥匙：换到配好的线", () => assert.equal(got && got.text, "备用线答的"));
  ok("模型没填钥匙：不直接报 E_NO_KEY", () => assert.ok(!got.err, "却报了 " + (got.err && got.err.code)));
}

// 7. 没钥匙且池里一条都换不到：如实报，并说清是哪家。
{
  const { env } = mkEnv({ next: null });
  env.catalog.route = () => ({ id: "glm-4.7-flash", prov: "zhipu", kind: "openai", key: "", base: "https://x", model: {} });
  const got = await createCall(env, once([]))("glm-nokey", req()).catch((e) => ({ err: e }));
  ok("没钥匙也没有备用：报 E_NO_KEY", () => assert.equal(got.err && got.err.code, "E_NO_KEY"));
  ok("没钥匙也没有备用：说清是哪一家", () => assert.match(String(got.err && got.err.message), /zhipu/));
}

console.log("\n" + pass + " 过 " + failCount + " 不过");
if (failCount) process.exit(1);