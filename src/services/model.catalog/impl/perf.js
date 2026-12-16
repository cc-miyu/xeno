const HIST = 16;
const EMPTY = { ttft: 0, tps: 0, n: 0 };

// 一次模型响应只记一次：TTFT 走 EWMA 给主模型挑选，最近 16 次走 p95 给
// 同供应商备用线的延迟起跑。逐 delta 不碰这里。
export function markPerf(perf, key, ttft, ms, chars) {
  const p = perf.get(key) || { ttft: 0, tps: 0, n: 0, hist: [] };
  const head = Number(ttft) > 0 ? Number(ttft) : Number(ms) || 0;
  const body = Math.max(0, Number(ms) - Number(ttft || 0));
  const tps = body > 0 && Number(chars) > 0 ? (Number(chars) * 1000) / body : 0;
  p.ttft = p.n ? (p.ttft * 0.7 + head * 0.3) : head;
  p.tps = p.n && tps ? (p.tps * 0.7 + tps * 0.3) : tps;
  p.n += 1;
  p.hist = (p.hist || []).concat(head);
  if (p.hist.length > HIST) p.hist.shift();
  if (p.hist.length >= 3) {
    const sorted = p.hist.slice().sort((a, b) => a - b);
    p.p95 = sorted[Math.floor((sorted.length - 1) * 0.95)];
  }
  perf.set(key, p);
}

export function readPerf(perf, key) {
  return (key && perf.get(key)) || Object.assign({}, EMPTY);
}
