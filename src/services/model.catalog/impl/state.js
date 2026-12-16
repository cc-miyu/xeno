import { fail } from "../../../core/index.js";
import { providerDefs } from "./providers.js";
import { createOcState } from "./state-oc.js";
import { createView } from "./state-view.js";

// 目录状态只做装配：本机模型、视图缓存、健康与实测账本各自成文件。
export function createCatalogState(opts) {
  const o = opts || {};
  if (!o.endpoint || !o.ocBase) throw fail("E_SERVICE_OP", { message: "model.catalog 需要 store.config 的 ENDPOINT / OC_BASE" });
  const PROVIDERS = providerDefs(o.endpoint, o.ocBase);
  const health = new Map();
  const perf = new Map();
  // 同一家写了多个号时，当前轮到第几个（prov → 下标）。只活在本实例内存里。
  const keyAt = new Map();
  // 配置对象是不可变的：每次保存都会生成新对象；providers 也是新数组。
  // view 只依赖 provider 可见性、ocBase 和 providers 数组，不依赖 lanes/key 内容。
  const holder = { current: { cfg: undefined, providers: undefined, gates: "", oc: false, view: null } };
  let providerRowCache = null;

  const bust = () => {
    holder.current = { cfg: undefined, providers: undefined, gates: "", oc: false, view: null };
  };
  const { live, setOcModels, ocInfo, clearOcModels } = createOcState({ bust });
  const { providersAll, view } = createView({ o, PROVIDERS, live, holder });

  function providerRows() {
    if (providerRowCache) return providerRowCache;
    providerRowCache = PROVIDERS.map((p) => ({
      id: p.id,
      order: p.order,
      name: p.name,
      baseField: p.baseField,
      baseLabel: p.baseLabel,
      basePlaceholder: p.basePlaceholder,
      keyField: p.keyField,
      keyLabel: p.keyLabel,
      keyPlaceholder: p.keyPlaceholder,
    }));
    return providerRowCache;
  }

  return {
    o, PROVIDERS, live, health, perf, keyAt, memo: () => holder.current, bust,
    setOcModels, ocInfo, clearOcModels, providersAll, view, providerRows,
  };
}
