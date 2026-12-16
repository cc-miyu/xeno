// 设备档位只读一次；判定口径统一在 lib/device.js，这里不做第二份。
// 低配不是“关动效”，而是把每段合成时间压短、把光栅预算按像素量收紧。
import { createTiers } from "../../../lib/device.js";

export function createProfile(view) {
  let cache = null;
  return () => {
    if (cache) return cache;
    const t = createTiers(view);
    cache = {
      low: t.cpu !== "wide",
      cpu: t.cpu,
      raster: t.raster,
      enter: t.enter,
      spring: t.spring,
      exit: t.exit,
      layerBudget: t.layerBudget,
    };
    return cache;
  };
}
