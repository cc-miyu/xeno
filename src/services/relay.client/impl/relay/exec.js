import { isMiyu, safeCall } from "../../../../core/index.js";
import { presentText, coerce } from "../../../../lib/errors/index.js";

export function createExec({ executor, postReply, log, canceled, activePlans }) {
  return async function exec(base, token, plan) {
    const id = String(plan.ev.id);
    let ok = false;
    let text = "";
    try {
      if (canceled.has(id)) {
        text = "命令已取消：侧栏等结果超时";
      } else if (plan.error) {
        text = plan.error;
      } else if (plan.p && plan.p.error) {
        text = plan.p.error;
      } else if (!plan.p) {
        text = "命令没有解析出可执行的动作";
      } else {
        const got = await executor.run(plan.p.name, plan.p.args, { turn: plan.turn });
        text = String((got && got.text) || "");
        if (got && got.hasMore) text += "\n（还有，cursor=" + got.cursor + "，要接着看就带上）";
        ok = true;
      }
    } catch (e) {
      const err = isMiyu(e) ? e : coerce(e, "E_TOOL_FAIL");
      text = presentText(err);
      if (err.code !== "E_CANCEL") log.warn("relay command failed", { code: err.code });
    } finally {
      canceled.delete(id);
      activePlans.delete(id);
      safeCall(() => plan.turn.close());
    }
    await postReply(base, token, id, ok, text);
  };
}
