import { fail, noteSoft } from "../../../core/index.js";
import { TIMING, trim, authOf, explain } from "./protocol.js";
import { createLegacy } from "./legacy.js";
export { TIMING, authOf, explain };

// 本机地址（含 ::1）：这几种地址连不上，原因几乎一定是"服务没起"或"端口不对"，
// 和外网不通不是一回事，提示词也必须是两套。
const LOCAL_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d+))?/i;

// 连接失败必须落到"下一步做什么"。
// 以前它是一句 "NetworkError when attempting to fetch resource." ——
// 既不说哪台机器，也不说下一步，用户只能猜端口、猜服务起没起。
function downAt(base, e) {
  const b = trim(base);
  const raw = String((e && (e.message || e.name)) || e || "没有给出原因");
  const m = LOCAL_RE.exec(b);
  if (m) {
    const port = m[1] || "49375";
    return fail("E_SERVICE_DOWN", {
      retryable: true,
      stage: "连本机服务",
      message: "连不上本机服务 " + b + "。按顺序看三件事："
        + "① 服务是不是没起 —— 终端里跑 `opencode serve --port " + port + "`；"
        + "② 端口对不对 —— ~/.config/opencode/service.json 里的端口要和这里一致，"
        + "不一致就去 ⚙ 把「本机地址」改成那个；"
        + "③ 起来了却还是这样就重启它一次。原始报错：" + raw,
    }, e);
  }
  return fail("E_NET", {
    retryable: true,
    stage: "连上游",
    message: "连不上 " + b + "（" + raw + "）：先确认这个地址在浏览器里能打开。",
  }, e);
}

export function createLocalTransport(opt) {
  const o = opt || {};
  const fetchImpl = o.fetch || ((...a) => fetch(...a));
  const log = o.log;
  const dirCache = new Map();
  const DIR_TTL = 60000;

  async function call(base, auth, path, opt2) {
    const q = opt2 || {};
    const res = await connect(base, auth, path, q);
    const txt = await res.text().catch(() => "");
    if (!res.ok) {
      let msg = "";
      try {
        const j = JSON.parse(txt) || {};
        msg = String((j.error && (j.error.message || j.error.code)) || j.message || "").slice(0, 160);
        if (!msg) msg = txt.slice(0, 120);
      } catch (e) { msg = txt.slice(0, 120); }
      throw fail(res.status === 401 ? "E_KEY_BAD" : "E_NET", {
        status: res.status,
        message: explain(res.status) + (msg ? "（" + msg + "）" : ""),
        stage: q.stage || "",
      });
    }
    if (!txt) return {};
    // 解析失败不能伪装成空对象：空对象会让上游以为"服务回了但没内容"，
    // 真正的原因是上游给了一段不是 JSON 的东西（常见是 HTML 错误页或登录页）。
    try { return JSON.parse(txt); } catch (e) {
      throw fail("E_NET", {
        message: "响应不是 JSON（" + txt.slice(0, 120) + "）",
        stage: q.stage || "解析响应",
      });
    }
  }

  async function connect(base, auth, path, q) {
    try {
      return await fetchImpl(trim(base) + path, {
        method: q.method || "GET",
        headers: Object.assign(
          { Authorization: auth, Accept: "application/json" },
          q.body ? { "Content-Type": "application/json" } : {},
          q.headers || {},
        ),
        body: q.body ? JSON.stringify(q.body) : undefined,
        signal: q.signal,
      });
    } catch (e) {
      // 用户点了停止、或者外层设了超时：这两种不是"连不上"，
      // 改判成服务故障会让界面去误导人重启服务。原样上抛，让上层收成 E_CANCEL / E_TIMEOUT。
      if (e && (e.name === "AbortError" || e.name === "TimeoutError")) throw e;
      throw downAt(base, e);
    }
  }

  function locate(base, auth, signal) {
    const b = trim(base);
    const hit = dirCache.get(b);
    if (hit && Date.now() - hit.at < DIR_TTL) return Promise.resolve(hit.d);
    return call(b, auth, "/api/model", { signal, stage: "取目录" })
      .then((got) => {
        const d = String((got && got.location && got.location.directory) || got.directory || "");
        if (d) dirCache.set(b, { d, at: Date.now() });
        return d;
      })
      .catch((e) => {
        // 目录拿不到不影响主链路（只是少一个相对路径基准），但不能当没发生：
        // 上游如果每次都失败，这里应该有累积痕迹，否则会表现为"莫名其妙建到别处"。
        noteSoft("oc-locate", ((e && e.code) || "") + ":" + ((e && e.message) || e));
        return "";
      });
  }

  async function listModels(base, key, signal) {
    const auth = authOf(key);
    const got = await call(trim(base), auth, "/api/model", { signal, stage: "拉模型" });
    // /api/model 能直接回 data/models，说明这是 OpenCode 老路。
    // 本机只走老路，不再探测 /chat/completions。
    const rows = Array.isArray(got && got.data) ? got.data : (Array.isArray(got && got.models) ? got.models : []);
    const out = [];
    const seen = new Set();
    for (const r of rows) {
      const id = String((r && (r.modelID || r.id)) || "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const cost = (r && r.cost) || {};
      const price = (x) => Number((((x || {}).text || {}).input || {}).price);
      out.push({
        id,
        modelID: id,
        providerID: String((r && r.providerID) || "opencode"),
        name: String((r && r.name) || id).trim(),
        free: !!(r && r.free) || /-free(?:$|-)/.test(id) || (price(cost) === 0 && Number((((cost.text || {}).output) || {}).price) === 0),
      });
    }
    return { models: out, directory: String((got && got.location && got.location.directory) || "") };
  }

  const legacy = createLegacy({ fetchImpl, call, locate });

  return {
    call, locate, listModels, legacyChat: legacy.legacyChat, authOf, explain,
    timing: TIMING,
    clearCaches() { dirCache.clear(); },
    log,
  };
}