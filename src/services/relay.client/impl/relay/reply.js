import spec from "../../../../../contracts/relay.json" with { type: "json" };
import { coerce } from "../../../../lib/errors/index.js";

export function createReply(log) {
  return async function postReply(base, token, id, ok, text) {
    const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout
      ? AbortSignal.timeout(5000) : undefined;
    const res = await fetch(base + spec.paths.reply, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Miyu-Token": token },
      body: JSON.stringify({ id, ok, text }),
      signal,
    }).catch((e) => {
      log.warn("relay reply failed", { id, code: coerce(e, "E_NET").code });
      return null;
    });
    if (!res) return;
    if (!res.ok) log.warn("relay reply failed", { id, status: res.status });
  };
}
