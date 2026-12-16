import { safeCall } from "../../../../core/index.js";
import relaySpec from "../../../../../contracts/relay.json" with { type: "json" };

const PAGE_MAX = 6000;
// 大屏截图（尤其是 2K/4K）直接丢给 tesseract 会白等十几秒；先缩到 960 宽。
const OCR_MAX_W = 960;
const VISION_MAX_W = 1600;

// 核显先把图缩到下游能吃的宽度：OCR 走灰度+提对比，视觉模型保留彩色。
// 两条路的分支形状完全一样，只有三个参数不同，所以参数化一次。
// 任何一步失败都只是降级（下一档），不打断主流程。
async function shrink(gpu, image, opt, back) {
  if (gpu && typeof gpu.image === "function") {
    try {
      const got = await gpu.image(image, opt);
      if (got && got.image) return got;
    } catch (e) { /* best-effort：回退 Canvas2D */ }
  }
  if (gpu && typeof gpu.fallback === "function") return gpu.fallback(image, back);
  return { image: String(image || ""), path: "none", width: 0, height: 0, ms: 0 };
}

const OCR_OPT = { maxWidth: OCR_MAX_W, mode: "gray", contrast: 1.18, quality: 0.82 };

export const shrinkForOcr = (gpu, image) => shrink(gpu, image, OCR_OPT, { maxWidth: OCR_MAX_W, quality: 0.82 });

// 视觉模型送图前也先过核显：4K 截图直接上传会拖慢首字节、浪费视觉 token。
const VISION_OPT = { maxWidth: VISION_MAX_W, mode: "color", quality: 0.9 };

export const shrinkForVision = (gpu, image) => shrink(gpu, image, VISION_OPT, { maxWidth: VISION_MAX_W, quality: 0.9 });

export async function ocrImage({ net, clock, getCfg, gpu }, image, knownCfg) {
  const cfg = knownCfg || getCfg() || {};
  // 端口与端点只有契约一个来源：端口是 config 里的 relayPort（缺了就落到
  // relay.json 的 defaultPort），路径是 relay.json 的 paths.ocr。
  // 这里曾经各写一份字面量 49380 / "/ocr"，改契约时它们不会跟着变，
  // 表现是 OCR 永远连不上而日志里一点异常都没有。
  const port = Number(cfg.relayPort) || relaySpec.defaultPort;
  const token = String(cfg.relayToken || "");
  if (!token) return { text: "", error: { code: "E_NO_OCR", message: "本机运行时还没连上，OCR 用不了" } };
  const smaller = await shrinkForOcr(gpu, image);
  const turn = clock.turn({ turnMs: 12000 });
  try {
    const res = await net.postJSON({
      url: "http://127.0.0.1:" + port + relaySpec.paths.ocr + "?token=" + encodeURIComponent(token),
      body: JSON.stringify({ image: String(smaller.image), lang: "chi_sim+eng" }),
    }, { signal: turn.signal });
    const got = (res && res.json) || {};
    if (!res || !res.ok || got.ok !== true) {
      return { text: "", error: { code: String(got.code || "E_OCR_FAIL"), message: String(got.error || got.message || ("OCR 返回 " + ((res && res.status) || 0))) } };
    }
    return {
      text: String(got.text || "").trim().slice(0, PAGE_MAX),
      lang: String(got.lang || ""),
      error: null,
      gpu: { path: String(smaller.path || "none"), ms: Number(smaller.ms || 0), hardware: Boolean(smaller.hardware), renderer: String(smaller.renderer || "") },
    };
  } catch (e) {
    return { text: "", error: { code: "E_OCR_FAIL", message: turn.signal.aborted ? "OCR 超过 12 秒" : String((e && e.message) || e).slice(0, 120) } };
  } finally {
    safeCall(() => turn.close());
  }
}
