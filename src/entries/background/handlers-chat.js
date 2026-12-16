import * as core from "../../core/index.js";
import * as errs from "../../lib/errors/index.js";

export function registerChat({ bus, out, host, ready }) {
  bus.on("chat", async (args) => {
    await ready;
    const turnId = String(args.turnId || "") || ("t" + Date.now().toString(36));
    try {
      const got = await host.api("session.turn").run(Object.assign({}, args, { turnId }), {
        delta: (id, t) => out.delta(id, t),
        think: (id, t) => out.think(id, t),
        reset: (id, text, all, meta) => {
          out.flush(id);
          bus.emit("reset", { turnId: id, text, model: (meta && meta.model) || "", reason: (meta && meta.reason) || "" });
        },
        switch: (id, meta) => bus.emit("switch", { turnId: id, ...meta }),
        tool: (id, c) => bus.emit("tool", { turnId: id, ...c, phase: "start" }),
        toolResult: (id, c) => bus.emit("tool", { turnId: id, ...c, phase: "end" }),
        done: (id, got) => {
          out.flush(id);
          bus.emit("done", { turnId: id, ...got });
        },
        fail: (id, err) => {
          out.flush(id);
          bus.emit("fail", { turnId: id, code: err.code, message: String(err.message || "") });
        },
      });
      out.flush(turnId);
      return got;
    } finally {
      out.flush(turnId);
    }
  });
  bus.on("vision", async (args) => {
    await ready;
    const turnId = String(args.turnId || "") || ("v" + Date.now().toString(36));
    try {
      const got = await host.api("screen.vision").run(Object.assign({}, args, { turnId }), {
        delta: (t) => out.delta(turnId, t),
        think: (t) => out.think(turnId, t),
        reset: (text) => {
          out.flush(turnId);
          bus.emit("reset", { turnId, text: String(text || ""), model: "", reason: "vision retry" });
        },
      });
      out.flush(turnId);
      bus.emit("done", { turnId, ...got });
      return got;
    } catch (e) {
      const err = core.isMiyu(e) ? e : errs.coerce(e);
      out.flush(turnId);
      bus.emit("fail", { turnId, code: err.code, message: String(err.message || "") });
      throw err;
    } finally {
      out.flush(turnId);
    }
  });
}
