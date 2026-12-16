const PAGE_MAX = 6000;
const ASK_DEFAULT = "看看这个页面：先用一句话说它是什么，再提取关键信息（标题、表格、按钮、提示或异常），最后给出我下一步最该做什么。没有出现在截图或正文里的东西不要编。";

export function messageOf(args) {
  const a = args || {};
  const ask = String(a.prompt || "").trim() || ASK_DEFAULT;
  const here = [a.title ? "页面标题：" + String(a.title).slice(0, 120) : "", a.url ? "页面地址：" + String(a.url).slice(0, 220) : ""]
    .filter(Boolean).join("\n");
  const page = a.text ? (a.meta ? "【页面信息（没有网页正文）】\n" : (a.ocr ? "【页面正文（本地 OCR，可能有错字）】\n" : "【页面正文】\n")) + String(a.text).slice(0, PAGE_MAX) : "";
  const body = [here, page, ask].filter(Boolean).join("\n\n");
  const content = a.image
    ? [{ type: "text", text: body }, { type: "image_url", image_url: { url: String(a.image) } }]
    : body;
  return [
    {
      role: "system",
      content: "你是 Xeno 的读屏助手。用户可能发来当前浏览器可视区域的截图，也可能只发当前页面正文。"
        + "只能依据收到的截图或正文回答；没有收到的细节不要猜。用简体中文，先结论后细节，适合直接整理成一份简短报告。"
        + "不要提终端、CLI、内部命令名或“命令不存在”；你这里没有浏览器工具可调，也不需要调。",
    },
    { role: "user", content },
  ];
}
