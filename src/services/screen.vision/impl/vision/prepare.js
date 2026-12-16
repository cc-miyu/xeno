import { fail } from "../../../../core/index.js";
import { coerce } from "../../../../lib/errors/index.js";
import { isInternal } from "../../../../lib/index.js";
import { isFileUrl } from "../../../../lib/net.js";
import { messageOf } from "./message.js";
import { ocrImage, shrinkForVision } from "./image.js";
import { readPage } from "./read.js";

export const PAGE_MAX = 6000;

// 先读正文，再决定要不要截图；只有“没有正文”或调用方明确要图时才截。
export async function prepareVision(ctx, args) {
  const a = args || {};
  let image = "";
  let title = String(a.title || "");
  let url = String(a.url || "");
  let tabId = a.tabId;
  let shotError = null;
  if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不会进入识屏/模型上下文" });
  const held = a.shotId ? ctx.shots.get(String(a.shotId)) : "";
  if (held) image = held;
  if (a.shotId) ctx.shots.delete(String(a.shotId));

  const page = a.text ? { text: String(a.text).slice(0, PAGE_MAX), title, url } : await readPage(ctx, tabId);
  title = title || page.title || "";
  url = url || page.url || "";
  if (!image && !page.text && !a.noCapture) {
    try {
      const shot = await ctx.capture(tabId);
      image = shot.image;
      title = title || shot.title;
      url = url || shot.url;
      tabId = tabId || shot.tabId;
      if (isFileUrl(url)) throw fail("E_TOOL_BLOCKED", { message: "file: 本地文件页不会进入识屏/模型上下文" });
      // run 内部截的图不会交给 UI，不留在 shots 里占内存。
      ctx.shots.delete(shot.shotId);
    } catch (e) {
      shotError = coerce(e);
    }
  }

  const cfg = ctx.getCfg() || {};
  const selected = String(a.model || "").trim();
  const primary = selected || ctx.catalog.pick(cfg, false) || "";
  const primaryMeta = primary ? ctx.catalog.find(primary, cfg) : null;
  const selectedVision = !!(primaryMeta && primaryMeta.caps && primaryMeta.caps.includes("vision"));
  let text = page.text || "";
  let ocr = false;
  let ocrError = null;
  let meta = false;
  const internal = !text && !!image && isInternal(url);
  // 内部页也先让 tesseract 读截图：新标签页的快捷入口只存在于画面里。
  let ocrGpu = null;
  if (!text && image) {
    const got = await ocrImage(ctx, image, cfg);
    ocrGpu = got.gpu || null;
    if (got.text) {
      text = got.text;
      ocr = true;
    } else {
      ocrError = got.error;
      if (internal) {
        text = "这一页是浏览器内部页：" + (title || "没有标题") + "（" + (url || "地址未知") + "）。"
          + "它没有可提取的网页正文，截图里只有浏览器界面或快捷入口，不要把它当成网页内容。";
        meta = true;
      }
    }
  }
  // 只有真正要把原图送给视觉模型时才做 1600 宽下采样；OCR 成功后走文字。
  let vision = { image, path: "none", width: 0, height: 0, ms: 0 };
  if (image && !text) vision = await shrinkForVision(ctx.gpu, image);
  if (!image && !text) {
    throw fail("E_PAGE_GONE", {
      message: "截图和页面正文都没拿到；这一页可能是 Firefox 内部页，或页面还没注入 Xeno",
      cause: shotError || page.error,
    });
  }
  return { image, title, url, tabId, page, text, ocr, meta, ocrError, vision, ocrGpu, selectedVision, primary, cfg };
}

export function attemptMessages(prepared, prompt, useImage) {
  return messageOf({
    prompt, title: prepared.title, url: prepared.url, text: prepared.text,
    ocr: prepared.ocr, meta: prepared.meta, image: useImage ? prepared.vision.image : "",
  });
}
