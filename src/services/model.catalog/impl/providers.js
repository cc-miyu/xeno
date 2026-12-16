// model.catalog 的静态模型目录：只放 provider/model 定义，不放路由逻辑。
// 供应商的展示名、钥匙字段和不可用名单在 contracts/providers.json 里只写一份；
// 这里只补运行期需要的 base、模型清单和能力。运行期只读，不持有配置或健康状态。
import providerSpec from "../../../../contracts/providers.json" with { type: "json" };

export const MOD = (id, label, caps, extra) =>
  Object.assign({ id, label, caps, tier: "speed", think: "none", toolStream: false, blurb: "", free: true }, extra || {});
const ZEN_BASE = "https://opencode.ai/zen/v1";
const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const XFYUN_BASE = "https://maas-api.cn-huabei-1.xf-yun.com/v2";
const META = new Map((providerSpec.providers || []).map((p) => [p.id, p]));

const provider = (id, base, models, extra) =>
  Object.assign({}, META.get(id) || { id }, { base, models }, extra || {});

// 只留免费且当前可用的模型。名单来自两家的公开目录（2026-12 实测）：
// OpenCode 本机 9 个、Zen 11 个；智谱 6 个旧条目里只有 3 个文本 Flash
// 实测可用，3 个视觉 Flash 已经不可用，直接不进池。
// 不在名单里的付费或下线模型不再进池，也不在设置页出现。
export const providerDefs = (endpoint, ocBase) => [
  provider("oc", ocBase, [
    MOD("big-pickle", "本机·Big Pickle", ["chat", "tools"], { tier: "main", blurb: "免费 · 20 万上下文 · 最稳" }),
    MOD("deepseek-v4.1-flash-free", "本机·DeepSeek-V4.1", ["chat", "tools"], { blurb: "免费 · 匿名共用池" }),
    MOD("mimo-v2.6-flash-free", "本机·MiMo-V2.6", ["chat", "tools"], { blurb: "免费 · 多模态" }),
    MOD("nemotron-3.5-super-vl-free", "本机·Nemotron-VL", ["chat", "tools"], { blurb: "免费 · 视觉" }),
    MOD("hy4-flash-free", "本机·Hy4 Flash", ["chat", "tools"], { blurb: "免费 · 多模态" }),
    MOD("iceman-free", "本机·Iceman", ["chat", "tools"], { blurb: "免费 · 轻快" }),
    MOD("flint-40b-free", "本机·Flint 40B", ["chat", "tools"], { blurb: "免费 · 小参数" }),
    MOD("nemotron-3.5-lightning-free", "本机·Nemotron-Lightning", ["chat", "tools"], { blurb: "免费 · 低延迟" }),
    MOD("seaglass-alpha-free", "本机·Seaglass", ["chat", "tools"], { blurb: "免费 · 轻量" }),
  ], { dynBase: "ocBase" }),
  provider("zen", ZEN_BASE, [
    MOD("big-pickle", "Big Pickle", ["chat", "tools"], { tier: "main", toolStream: true, blurb: "免费 · 推理 · 20 万上下文" }),
    MOD("deepseek-v4.1-flash-free", "DeepSeek-V4.1-Flash", ["chat", "vision", "tools"], { blurb: "免费 · 能看图" }),
    MOD("mimo-v2.6-flash-free", "MiMo-V2.6-Flash", ["chat", "vision", "tools"], { tier: "vision", blurb: "免费 · 多模态" }),
    MOD("nemotron-3.5-super-vl-free", "Nemotron 3.5 Super VL", ["chat", "vision", "tools"], { tier: "vision", blurb: "免费 · 视觉" }),
    MOD("jev-1.13-free", "Jev 1.13 Free", ["chat", "vision", "tools"], { blurb: "免费 · 看图" }),
    MOD("hy4-flash-free", "Hy4 Flash Free", ["chat", "vision", "tools"], { blurb: "免费 · 多模态" }),
    MOD("iceman-free", "Iceman Free", ["chat", "tools"], { blurb: "免费 · 最快" }),
    MOD("beam-free", "Beam Free", ["chat", "tools"], { blurb: "免费 · 长上下文" }),
    MOD("flint-40b-free", "Flint 40B Free", ["chat", "tools"], { blurb: "免费 · 小参数" }),
    MOD("nemotron-3.5-lightning-free", "Nemotron 3.5 Lightning", ["chat", "tools"], { blurb: "免费 · 低延迟" }),
    MOD("seaglass-alpha-free", "Seaglass Alpha Free", ["chat", "tools"], { blurb: "免费 · 轻量" }),
  ]),
  provider("zhipu", endpoint, [
    MOD("glm-4.7-flash", "GLM-4.7-Flash", ["chat", "tools"], { tier: "main", think: "force", toolStream: true, blurb: "免费 · 200K · 主力" }),
    MOD("glm-4.5-flash", "GLM-4.5-Flash", ["chat", "tools"], { think: "auto", blurb: "免费 · 128K · 4.7 忙时接替" }),
    MOD("glm-4-flash", "GLM-4-Flash", ["chat"], { blurb: "免费 · 最轻，秒回" }),
  ], { alt: "https://open.bigmodel.cn/api/coding/paas/v4" }),
  provider("openrouter", OPENROUTER_BASE, [
    // 免费池 20RPM / 50 次一天，路由到哪个模型不确定：系统提示只留最小一份。
    MOD("openrouter/free", "OpenRouter·自动免费池", ["chat", "tools"], { tier: "main", compact: true, blurb: "免费 · 自动挑免费模型" }),
    MOD("recursive/flint-v1.1:free", "OpenRouter·Flint v1.1", ["chat"], { blurb: "免费 · 实测可用" }),
  ]),
  provider("xfyun", XFYUN_BASE, [
    // 1.7B 纯文本，8K 上下文：整份工具清单会直接吃掉首字预算。
    MOD("spark-x2.5-1.7b", "讯飞·Spark 1.7B", ["chat", "tools"], { compact: true, blurb: "免费 · 1.7B · 纯文本工具" }),
  ]),
];

// 本机服务端动态目录全收；这张静态名单只用来给模型打“免费”标签，
// 不再作为过滤条件。服务端标了 paid / 名字不带 -free 的模型也要能选。
export const FREE_IDS = new Set(
  providerDefs("", "")
    .flatMap((p) => (p.models || []).filter((m) => m.free !== false).map((m) => m.id)),
);


// 哪些 provider 要等钥匙才进模型池，由 contracts/providers.json 的
// hiddenUntilKey 决定；catalog 不再认 provider id。
export const KEYED = Array.from(META.values()).filter((p) => p.hiddenUntilKey);
const KEYED_AT = new Map(KEYED.map((p, i) => [p.id, i]));
export function visibleProviders(all, withOc, gates) {
  return all.filter((p) => {
    if (p.id === "oc") return withOc;
    const at = KEYED_AT.get(p.id);
    return at === undefined || !!gates[at];
  });
}

// 2026-11-30 中国出口实测：Beam 403（地区限制）、Jev 不在目录、Tidepool 400
// （Model is unavailable）。名单由 contracts/providers.json 的 oc.blocked 提供；
// 以后恢复地区或服务端修好，改契约即可重新动态收录。
export const OC_BLOCKED = new Set((META.get("oc") && META.get("oc").blocked) || []);
