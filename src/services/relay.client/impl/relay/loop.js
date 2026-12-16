import spec from "../../../../../contracts/relay.json" with { type: "json" };
import { coerce } from "../../../../lib/errors/index.js";

const RETRY_MIN_MS = 250;
const RETRY_MAX_MS = 2500;

export function createLoop({ getCfg, sleep, attach, log, isStopped, setState, setRunning }) {
  return async function loop() {
    let retry = 0;
    try {
      while (!isStopped()) {
        const cfg = getCfg();
        if (!cfg || !cfg.relayToken) { setState("wait"); await sleep(5000); continue; }
        const port = Number(cfg.relayPort) || spec.defaultPort;
        try {
          await attach("http://127.0.0.1:" + port, cfg.relayToken);
          retry = 0;
        } catch (e) {
          if (!isStopped()) log.warn("relay attach failed", { code: coerce(e, "E_NET").code });
          setState("off");
        }
        if (!isStopped()) {
          const wait = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * (2 ** Math.min(retry, 4)));
          retry += 1;
          await sleep(wait);
        }
      }
    } finally {
      setRunning(false);
      setState("off");
    }
  };
}
