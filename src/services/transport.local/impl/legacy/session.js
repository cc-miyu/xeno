import { fail } from "../../../../core/index.js";
import { WATCH, modelBody, promptText } from "../protocol.js";

// 建会话 + 订阅事件流 + 发 prompt；这三步失败都带明确 stage。
export async function openSession(ctx) {
  const { call, b, auth, req, signal, locate } = ctx;
  ctx.dir = req.directory || await locate(b, auth, signal);
  const who = Object.assign(
    {},
    ctx.dir ? { location: { directory: ctx.dir } } : {},
    req.modelId ? { model: modelBody(req.modelId, req.providerId) } : {},
  );
  // 会话级把工具权限全部 deny：模型调它自带的 shell / read / write 会被
  // “Blocked by configuration policy” 硬拒，只剩 miyu 文本协议一条出口。
  // 这是唯一不依赖模型听话的堵法；服务端不认这几个字段时会回 400，
  // 下面退回不带约束的建会话，不让它变成一个建不了会话的硬故障。
  const hard = Object.assign({}, who,
    req.agentId ? { agent: String(req.agentId) } : {},
    { permissions: [{ action: "tool.use", resource: "*", effect: "deny" }] },
  );
  let created;
  try {
    created = await call(b, auth, "/api/session", { method: "POST", signal, stage: "建会话", body: hard });
  } catch (e) {
    // 只有“服务端不认这几个字段”才值得退回：4xx。
    // 401 是钥匙错、网络中断是网络问题——重打一次不会变好，只会把一次失败变成两次。
    const st = e && e.status;
    if (st !== 400 && st !== 404 && st !== 422) throw e;
    created = await call(b, auth, "/api/session", { method: "POST", signal, stage: "建会话", body: who });
  }
  const first = created && Array.isArray(created.data) ? created.data[0] : (created && created.data);
  ctx.sid = (first && first.id) || (created && created.id) || (created && created.sessionID) || "";
  if (!ctx.sid) throw fail("E_INTERNAL", { message: "建会话没拿到 id：" + JSON.stringify(created).slice(0, 120), stage: "建会话" });

  const qs = WATCH.map((t) => "types=" + encodeURIComponent(t)).join("&")
    + (ctx.dir ? "&location[directory]=" + encodeURIComponent(ctx.dir) : "");
  const evRes = await ctx.fetchImpl(b + "/api/event?" + qs, {
    headers: { Authorization: auth, Accept: "text/event-stream" },
    signal,
  });
  if (!evRes.ok) throw fail("E_NET", { status: evRes.status, message: "订阅事件流被拒：" + evRes.status, stage: "订阅" });
  if (!evRes.body) throw fail("E_STREAM_CUT", { message: "服务不支持流式读取", stage: "订阅" });
  ctx.reader = evRes.body.getReader();

  await call(b, auth, "/api/session/" + encodeURIComponent(ctx.sid) + "/prompt", {
    method: "POST", signal, stage: "发消息", body: { text: promptText(req.messages) },
  });
}
