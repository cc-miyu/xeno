import { fail } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";
import { closeLive } from "../../../../lib/index.js";
import { buildAttempts } from "./attempts.js";
import { attemptMessages } from "./prepare.js";

export async function runAttempts(ctx, prepared, args, sink, turnId) {
  const a = args || {};
  const s = sink || {};
  const attempts = buildAttempts({
    catalog: ctx.catalog, cfg: prepared.cfg, primary: prepared.primary,
    selectedVision: prepared.selectedVision, text: prepared.text, image: prepared.image,
  });
  if (!attempts.length) {
    throw fail("E_NO_KEY", {
      message: prepared.image && !prepared.text
        ? "这一页没有可读正文（新标签页 / about: 内部页）；本机 OCR 也不可用" + (prepared.ocrError && prepared.ocrError.message ? "（" + prepared.ocrError.message + "）" : "") + "。装好 tesseract 后，任何文本模型都能读这一页；或者去设置里勾一个带 vision 的模型"
        : "模型池里没有可用的线，去设置里勾一个模型",
    });
  }
  if (ctx.live.has(turnId)) throw fail("E_BUSY", { message: "这个识屏 turnId 还在跑：" + turnId });
  const turn = ctx.clock.turn({ turnMs: prepared.cfg.turnMs });
  ctx.live.set(turnId, turn);
  let last = null;
  try {
    let attemptIndex = 0;
    for (const item of attempts) {
      // 上一条候选如果已经吐了半截再失败，下一条候选不能接着往同一段里粘。
      if (attemptIndex > 0 && typeof s.reset === "function") s.reset("");
      attemptIndex += 1;
      const useImage = !!(item.useImage && prepared.image);
      const messages = attemptMessages(prepared, a.prompt, useImage);
      try {
        const got = await ctx.gateway.call(item.ref, {
          messages,
          maxTokens: Number(prepared.cfg.maxTokens) > 0 ? Number(prepared.cfg.maxTokens) : 0,
          think: "off",
          firstByteMs: prepared.cfg.firstByteMs,
          requestMs: prepared.cfg.requestMs,
          turn,
        }, {
          onDelta: (t) => { if (typeof s.delta === "function") s.delta(t); },
          onThink: (t) => { if (typeof s.think === "function") s.think(t); },
        });
        return {
          turnId,
          image: useImage ? prepared.vision.image : "",
          title: prepared.title,
          url: prepared.url,
          mode: useImage ? "vision" : (prepared.meta ? "meta" : (prepared.ocr ? "ocr" : "text")),
          model: got.model || item.ref,
          label: ctx.catalog.label(item.ref, prepared.cfg),
          content: got.content || "",
          reasoning: got.reasoning || "",
          meta: {
            ttft: got.ttft, ms: got.ms, usage: got.usage, finish: got.finish,
            gpu: { ocr: prepared.ocrGpu, vision: { path: prepared.vision.path, ms: prepared.vision.ms, hardware: Boolean(prepared.vision.hardware), renderer: String(prepared.vision.renderer || "") } },
          },
        };
      } catch (e) {
        last = coerce(e);
        if (last.code === "E_CANCEL") throw last;
      }
    }
    if (last && last.code === "E_RATE") {
      throw fail("E_RATE", {
        message: "模型都在限流，这一页又" + (prepared.text ? "没有可用文字" : "只有图、没有正文") + (prepared.ocrError && prepared.ocrError.message ? "；本机 OCR 也不可用（" + prepared.ocrError.message + "）" : "") + "。稍后再试，或者装 tesseract 后让文本模型读这一页。",
        cause: last,
      });
    }
    throw last || fail("E_TOOL_FAIL", { message: "模型没有回话" });
  } finally {
    closeLive(ctx.live, turnId, turn);
  }
}
