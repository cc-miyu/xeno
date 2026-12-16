import commands from "../../contracts/commands.json" with { type: "json" };
import { command, run } from "./control/command.js";

export const TOOL_NAME = commands.tool;
export const USAGE = commands.usage;

// 动词表用契约里的那一份，处理器按动词生成，不手写第二份清单
export const HANDLERS = Object.fromEntries(commands.verbs.map((v) => [v.verb, (t, body) => run(v.verb, t, body)]));

// 命令行解析结果只缓存最后一条：执行器会再按 schema 校验出一份新参数，缓存不攒历史。
let lastParse = { key: "", result: null };

export function parseCommand(cmd, body) {
  const line = String(cmd || "").trim();
  const text = String(body == null ? "" : body);
  const cacheable = text.length <= 1024;
  const key = line + "\u0000" + text;
  if (cacheable && lastParse.key === key) return lastParse.result;
  const result = command(line, text, USAGE);
  if (result._verb) delete result._verb;
  Object.freeze(result);
  if (result.args) Object.freeze(result.args);
  lastParse = cacheable ? { key, result } : { key: "", result: null };
  return result;
}
