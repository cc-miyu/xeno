export const DEFAULTS = {
  turnMs: 300000,
  requestMs: 20000,
  firstByteMs: 10000,
  idleMs: 8000,
};

const timers = new Set();
export const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
export const clock = nowMs;
export const noop = () => {};

// setTimeout 的 delay 是 32 位有符号整数：超过 2147483647 会被实现成「立刻触发」。
// 实测 after(3e9, fn) 5 毫秒就跑了，after(Infinity, fn) 0 毫秒。
// 这不是理论问题：隔离通道的超时以前放在内核里校验，只查正数、没有上界，
// 传一个大数进去，所有 Worker 调用会在 0 毫秒超时，而报错是「等太久」。
const MAX_DELAY = 2147483647;

export function after(ms, fn) {
  const raw = Number(ms);
  // NaN 落 0（立刻触发，坏得明显）；Infinity 当「能设的最大值」，不当作 0。
  const wait = Number.isFinite(raw) ? Math.min(MAX_DELAY, Math.max(0, raw)) : (raw === Infinity ? MAX_DELAY : 0);
  const t = setTimeout(() => { timers.delete(t); fn(); }, wait);
  timers.add(t);
  return t;
}

export function drop(t) {
  if (!t) return;
  timers.delete(t);
  clearTimeout(t);
}

export const pendingTimers = () => timers.size;
export const later = (ms, fn) => after(ms, fn);
export const cancelLater = (t) => drop(t);
export function flushTimers() {
  timers.forEach((t) => clearTimeout(t));
  timers.clear();
}

export function signalOf(x) {
  if (!x) return null;
  if (typeof x.addEventListener === "function") return x;
  if (x.signal && typeof x.signal.addEventListener === "function") return x.signal;
  return null;
}
