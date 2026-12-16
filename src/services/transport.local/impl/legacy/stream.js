import { fail } from "../../../../core/index.js";

const MAX_LINE = 1024 * 1024;

// 吃 chunk 时只在 chunk 末尾切一次前缀，避免每行复制剩余字符串的 O(n²)。
function eat(ctx, handle, chunk) {
  if (!chunk) return false;
  ctx.buf += ctx.dec.decode(chunk, { stream: true });
  let pos = 0;
  let nl = ctx.buf.indexOf("\n", pos);
  while (nl >= 0) {
    const line = ctx.buf.slice(pos, nl);
    pos = nl + 1;
    // 不在每行复制 trim：JSON.parse 吃前后空白；空行/注释行按首字符跳过。
    nl = ctx.buf.indexOf("\n", pos);
    if (!line || line.charCodeAt(0) === 58) continue;
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5);
    // 空 data: 是合法空事件，不是结束帧；继续读，别把后续正文截断。
    if (!raw.trim()) continue;
    if (raw.length <= 8 && raw.trim() === "[DONE]") { ctx.buf = ctx.buf.slice(pos); return true; }
    let ev = null;
    try { ev = JSON.parse(raw); } catch (e) { continue; }
    handle(ev);
    if (ctx.done) { ctx.buf = ctx.buf.slice(pos); return true; }
  }
  if (pos) ctx.buf = ctx.buf.slice(pos);
  // 对端只发一行不带换行的巨型“data:”，不能无限吃内存。
  if (ctx.buf.length > MAX_LINE) throw fail("E_STREAM_CUT", { message: "事件流单行超过 1MB，已经掐断", stage: "读流" });
  return false;
}

// 只给“第一口”挂一次探针计时：300ms 内没字节就先让消息表轮询接管。
export async function readStream(ctx, handle) {
  const { reader } = ctx;
  const first = await new Promise((resolve, reject) => {
    const cancel = ctx.nap(Math.max(1, ctx.probeMs), () => resolve({ timeout: true }));
    reader.read().then((r) => { cancel(); resolve({ r }); }, (e) => { cancel(); reject(e); });
  });
  if (ctx.done) return;
  if (first.timeout) {
    if (!ctx.streamed) return;
    if (ctx.out) ctx.finish();
    return;
  }
  if (!first.r || first.r.done) {
    if (ctx.out) ctx.finish();
    return;
  }
  if (ctx.q.touch) ctx.q.touch();
  if (eat(ctx, handle, first.r.value) && ctx.done) return;
  while (!ctx.done && ctx.reader) {
    let r;
    try { r = await ctx.reader.read(); } catch (e) { if (!ctx.done) throw e; return; }
    if (ctx.done) return;
    if (!r || r.done) { if (ctx.out) ctx.finish(); return; }
    if (ctx.q.touch) ctx.q.touch();
    if (eat(ctx, handle, r.value) && ctx.done) return;
  }
}
