import { prepareVision } from "./prepare.js";
import { runAttempts } from "./attempts-run.js";

export function createRun(ctx) {
  let seq = 0;
  return async function run(args, sink) {
    const a = args || {};
    const turnId = String(a.turnId || "") || ("v" + (++seq).toString(36));
    const prepared = await prepareVision(ctx, a);
    return runAttempts(ctx, prepared, a, sink, turnId);
  };
}
