// 低功耗判定只在这一个地方：侧栏 DOM 上限、思考缓存、首屏装饰共用同一口径。
// 口径本身在 lib/device.js（CPU 与光栅分开），这里只做“这算不算吃紧”的结论。
import { createTiers } from "../../../lib/device.js";

export function isLowPower(nav) {
  if (!nav) return false;
  // createTiers 需要 view，但这里只关心 CPU 档；用最小对象喂给它即可。
  const t = createTiers({ navigator: nav, devicePixelRatio: 1, innerWidth: 420, innerHeight: 900 });
  return t.cpu !== "wide";
}

export function panelLimits(low) {
  return low
    ? { maxItems: 24, thinkMax: 60000 }
    : { maxItems: 48, thinkMax: 200000 };
}
