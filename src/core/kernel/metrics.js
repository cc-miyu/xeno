export const LATENCY_N = 50;
export const SAMPLE_MASK = 31;
export const EMPTY_ARGS = Object.freeze([]);
export const EMPTY_STATS = () => ({ calls: 0, fails: 0, streak: 0, ms: new Float64Array(LATENCY_N), at: 0, n: 0 });
export const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

// 字节口径按 UTF-8 算。以前用 a.length（UTF-16 码元），4096 个汉字报 4096 字节、
// 实际 12288，64KB 的闸门等于给了三倍额度。
export function utf8Bytes(s) {
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) { n += 4; i += 1; }
    else n += 3;
  }
  return n;
}

// 量字节不裁决大小：上限是策略，由调用方（内核实例配置）给，不写死在这里。
// 以前 MAX_ARGS 是模块常量，等于把"一次调用最多多大"焊在内核里，
// 而内核只该知道"怎么量"，不该知道"允许多大"。
export function argsBytes(list, cap) {
  let n = 0;
  for (const a of list) {
    if (a == null) { n += 4; continue; }
    const t = typeof a;
    if (t === "string") { n += utf8Bytes(a); if (cap && n > cap) return n; continue; }
    if (t === "number" || t === "boolean" || t === "bigint") { n += 8; continue; }
    try { n += utf8Bytes(JSON.stringify(a)); } catch (e) { n += 512; }
    if (cap && n > cap) return n;
  }
  return n;
}

export function p95Of(s) {
  if (!s.n) return 0;
  const list = Array.from(s.ms.subarray(0, s.n)).sort((a, b) => a - b);
  return list[Math.min(list.length - 1, Math.floor(list.length * 0.95))];
}

// 只记账，不裁决。以前这里有一张“致命码表”和连续失败计数，用来把服务打进
// 永久下线；现在错了就抛给调用方、下一次自然重试，账本只回答“这个服务有多忙、错了多少”。
export function record(stats, id, started, err, timed) {
  const s = stats.get(id);
  if (!s) return;
  s.calls += 1;
  if (timed) {
    s.ms[s.at] = Math.max(0, nowMs() - started);
    s.at = (s.at + 1) % LATENCY_N;
    if (s.n < LATENCY_N) s.n += 1;
  }
  if (err) { s.fails += 1; s.streak += 1; } else { s.streak = 0; }
}
