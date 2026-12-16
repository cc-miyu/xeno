// 当 redirect-guard 安装失败时，隔离 Worker 必须被关闭而不是继续出网。
// 跑法：node qa/test-guard-failclosed.mjs
import assert from "node:assert/strict";
import { createSpawner } from "../src/lib/worker/spawn.js";

let pass = 0;
let bad = 0;
const ok = (name, fn) => {
  try {
    fn();
    pass += 1;
    console.log("✓ " + name);
  } catch (e) {
    bad += 1;
    console.log("✗ " + name + " —— " + ((e && e.message) || e));
  }
};

const platform = {
  browser: {
    runtime: { getURL: (file) => "moz-extension://abc/" + file },
  },
};
const def = {
  manifest: {
    id: "net.fetch",
    isolation: "worker",
    provides: ["fetchText"],
    worker: "net.worker.js",
  },
};
const fakeWorker = () => ({
  onmessage: null,
  onerror: null,
  terminate() {},
  postMessage() {},
});

ok("guard 缺失时 Worker spawn 返回 null，且不创建 Worker", () => {
  let created = 0;
  const spawn = createSpawner({
    platform,
    allowWorker: false,
    workerFactory: () => { created += 1; return fakeWorker(); },
  });
  assert.equal(spawn(def, () => {}), null);
  assert.equal(created, 0);
});

ok("guard 已安装时 Worker 正常创建", () => {
  let created = 0;
  const spawn = createSpawner({
    platform,
    allowWorker: true,
    workerFactory: () => { created += 1; return fakeWorker(); },
  });
  const box = spawn(def, () => {});
  assert.ok(box && typeof box.handle === "function");
  assert.equal(created, 1);
  box.dispose();
});

ok("默认仍允许 Worker（兼容既有调用方）", () => {
  const spawn = createSpawner({
    platform,
    workerFactory: () => fakeWorker(),
  });
  const box = spawn(def, () => {});
  assert.ok(box && typeof box.handle === "function");
  box.dispose();
});

console.log("\nredirect-guard fail-closed 回归：" + pass + " 过 " + bad + " 不过");
if (bad) process.exit(1);
