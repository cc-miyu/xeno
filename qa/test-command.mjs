import fs from "fs";
import { fileURLToPath } from "url";
import { command } from "../src/lib/control/command.js";

// 表驱动改写的行为等价性：快照由改写前的实现生成（qa/command.golden.json），
// 现在只跑新实现，逐字对快照。快照里的每一条都对应一种落位方式：
// 开关（--k=v / --k v / 布尔 / 缺值 / 未知开关）、内联赋值（k=v）、数字、枚举、文字、
// 正文 body、enter 约定、以及各类报错。新增 land 时按同样的形状补一条。
const U = "用法：xeno <命令>";
const golden = JSON.parse(fs.readFileSync(fileURLToPath(new URL("./command.golden.json", import.meta.url)), "utf8"));

let bad = 0;
for (const [line, body, want] of golden) {
  const got = command(line, body === null ? undefined : body, U);
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad += 1;
    console.log("✗ " + JSON.stringify(line) + "\n  得到 " + JSON.stringify(got) + "\n  期望 " + JSON.stringify(want));
  }
}
console.log(bad ? "\n" + bad + " / " + golden.length + " 项不一致" : "全过：" + golden.length + " 条命令与快照逐字一致");
process.exit(bad ? 1 : 0);
