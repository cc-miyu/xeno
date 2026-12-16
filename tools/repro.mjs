import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const run = () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "miyu-repro-"));
  const stdout = execFileSync("node", [path.join(path.dirname(new URL(import.meta.url).pathname), "package.mjs")], {
    encoding: "utf8",
    env: Object.assign({}, process.env, { MIYU_OUT: out, MIYU_RUNTIME_URL: "", MIYU_XPI_URL: "" }),
  });
  const line = stdout.split("\n").find((x) => x.startsWith("RELEASE "));
  if (!line) throw new Error("package.mjs 没输出 RELEASE");
  const rel = JSON.parse(line.slice(8));
  fs.rmSync(out, { recursive: true, force: true });
  return rel;
};

const a = run();
const b = run();
if (a.xpi.sha !== b.xpi.sha) throw new Error("xpi 不可复现：" + a.xpi.sha + " != " + b.xpi.sha);
if (a.runtime.sha !== b.runtime.sha) throw new Error("runtime 不可复现：" + a.runtime.sha + " != " + b.runtime.sha);
if (a.source.sha !== b.source.sha) throw new Error("source 不可复现：" + a.source.sha + " != " + b.source.sha);
console.log("REPRO " + JSON.stringify({ xpi: a.xpi.sha, runtime: a.runtime.sha, source: a.source.sha }));
