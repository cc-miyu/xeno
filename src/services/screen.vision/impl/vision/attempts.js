export function buildAttempts({ catalog, cfg, primary, selectedVision, text, image }) {
  const attempts = [];
  const seen = new Set();
  const add = (ref, useImage) => {
    if (!ref || seen.has(ref)) return;
    seen.add(ref);
    attempts.push({ ref, useImage: !!useImage });
  };
  // 先用用户当前选的模型：有正文就按文本走；没有正文但有截图时，
  // 不能把纯文本模型硬塞进去，否则它只会说“没收到截图/也没收到正文”。
  if (text) add(primary, false);
  else if (selectedVision && image) add(primary, true);
  if (text) for (const ref of catalog.candidateSet(cfg, "chat", primary, 3)) add(ref, false);
  // 已经有正文时，备用视觉候选只做纯文本兜底，不再重复上传同一张截图：
  // 图只在“没有正文、只能看图”的路径上发一次。
  if (image) for (const ref of catalog.visionCandidates(cfg, 3)) add(ref, !text);
  return attempts;
}
