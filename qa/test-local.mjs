// transport.local 的失败语义：每一种「连不上」都要说清是哪台机器、下一步做什么。
// 这里的假 fetch 只回答一件事——旧实现会不会把 "Failed to fetch" 原样丢给用户。
import assert from "node:assert/strict";
import { createLocalTransport } from "../src/services/transport.local/impl/local-opencode.js";

let pass = 0;
let fail = 0;
const ok = (name, fn) => {
  try {
    fn();
    pass += 1;
    console.log("  ✓ " + name);
  } catch (e) {
    fail += 1;
    console.log("  ✗ " + name + " —— " + ((e && e.message) || e));
  }
};

const LOCAL = "http://127.0.0.1:49375";
const AUTH = "Basic b3BlbmNvZGU6eA==";

// 造一个只抛错的 fetch：模拟端口上没人应答。
const refusing = (err) => async () => {
  throw err;
};
// 造一个返固定文本的 fetch。
const replying = (status, body) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => body,
});

const make = (fetchImpl) => createLocalTransport({ fetch: fetchImpl, log: { warn() {}, info() {}, debug() {} } });

// 1. 本机端口没人应答：不能是英文 "Failed to fetch"，要指出是哪个地址 + 怎么起服务。
await (async () => {
  const t = make(refusing(new TypeError("NetworkError when attempting to fetch resource.")));
  let err = null;
  await t.call(LOCAL, AUTH, "/api/model").catch((e) => {
    err = e;
  });
  ok("本机连不上：码是 E_SERVICE_DOWN", () => assert.equal(err && err.code, "E_SERVICE_DOWN"));
  ok("本机连不上：说清是哪个地址", () => assert.match(String(err && err.message), /127\.0\.0\.1:49375/));
  ok("本机连不上：给出一条能照做的命令", () => assert.match(String(err && err.message), /opencode serve/));
  // 合同是「先给中文可执行指引」，不是「不许出现一个英文单词」：
// 原始报错作为附注保留，排障时有用。所以断言是"英文只能出现在附注里，
// 不能占着开头当唯一信息"——这比"完全不许有英文"更贴近真正要防的东西。
  ok("本机连不上：开头就是中文结论，不是裸英文", () =>
    assert.match(String(err && err.message), /^连不上本机服务 https?:\/\/127\.0\.0\.1:49375/));
  ok("本机连不上：原始报错只能作为附注", () => {
    const msg = String(err && err.message);
    const at = msg.indexOf("NetworkError");
    assert.ok(at > msg.indexOf("opencode serve"), "英文报错必须排在可执行动作之后");
  });
})();

// 2. 用户自己点了停止：AbortError 必须原样上抛，不能被改判成"服务挂了"。
await (async () => {
  const abort = new Error("已停下");
  abort.name = "AbortError";
  const t = make(refusing(abort));
  let err = null;
  await t.call(LOCAL, AUTH, "/api/model", { signal: {} }).catch((e) => {
    err = e;
  });
  ok("主动取消：不伪装成服务故障", () => assert.notEqual(err && err.code, "E_SERVICE_DOWN"));
  ok("主动取消：原样抛出 AbortError", () => assert.equal(err && err.name, "AbortError"));
})();

// 3. 上游是别的机器：说清是哪台，但不要冒充"本机服务"。
await (async () => {
  const t = make(refusing(new TypeError("NetworkError when attempting to fetch resource.")));
  let err = null;
  await t.call("https://api.example.com", AUTH, "/v1/chat").catch((e) => {
    err = e;
  });
  ok("外网连不上：码是 E_NET", () => assert.equal(err && err.code, "E_NET"));
  ok("外网连不上：带上地址", () => assert.match(String(err && err.message), /api\.example\.com/));
  ok("外网连不上：不冒充本机服务", () => assert.ok(!/本机服务/.test(String(err && err.message))));
})();

// 4. 401 仍然走钥匙错，不被新的连接判断改写。
await (async () => {
  const t = make(replying(401, '{"error":{"message":"bad password"}}'));
  let err = null;
  await t.call(LOCAL, AUTH, "/api/model").catch((e) => {
    err = e;
  });
  ok("401：码是 E_KEY_BAD", () => assert.equal(err && err.code, "E_KEY_BAD"));
  ok("401：带上服务端原话", () => assert.match(String(err && err.message), /bad password/));
})();

// 5. 回了登录页而不是 JSON：要说是"不是 JSON"，不能伪装成空对象。
await (async () => {
  const t = make(replying(200, "<!doctype html><title>login</title>"));
  let err = null;
  await t.call(LOCAL, AUTH, "/api/model").catch((e) => {
    err = e;
  });
  ok("非 JSON：报解析失败而不是空对象", () => assert.equal(err && err.code, "E_NET"));
  ok("非 JSON：带上开头一段原文", () => assert.match(String(err && err.message), /不是 JSON/));
})();

// 6. 正常返回：不因为新加的判断被误伤。
await (async () => {
  const t = make(replying(200, '{"data":[{"id":"m1","name":"M1"}]}'));
  const got = await t.call(LOCAL, AUTH, "/api/model");
  ok("正常返回：照旧解析", () => assert.equal(got.data[0].id, "m1"));
})();

console.log("\n" + pass + " 过 " + fail + " 不过");
if (fail) process.exit(1);