import { createServer } from "node:http";

const enc = (s) => Buffer.from(s);
const frame = (obj) => "data: " + JSON.stringify(obj) + "\n\n";

function bodyOf(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      try { resolve(JSON.parse(raw || "{}")); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startMockGateway(opt = {}) {
  const dropped = new Map();
  const server = createServer(async (req, res) => {
    if (req.method !== "POST" || !req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end("not found");
      return;
    }
    let body;
    try { body = await bodyOf(req); } catch (e) { res.writeHead(400).end("bad body"); return; }
    const model = String(body.model || "fast");
    const text = String(((body.messages || [])[0] || {}).content || "");
    const tag = text.startsWith("scenario:") ? text.slice(9) : "";
    const mode = tag && tag !== "normal" ? tag : model;

    if (mode === "rate") {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
      res.end('{"error":{"message":"rate limited"}}');
      return;
    }
    if (mode === "badkey") {
      res.writeHead(401, { "content-type": "application/json" });
      res.end('{"error":{"message":"bad key"}}');
      return;
    }
    if (mode === "server500") {
      res.writeHead(500, { "content-type": "application/json" });
      res.end('{"error":{"message":"upstream exploded"}}');
      return;
    }

    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.flushHeaders();

    if (mode === "silent") {
      // 永不发字，等客户端 firstByte 超时自己 abort。
      await sleep(1200);
      try { res.end(); } catch (e) { /* 已断开 */ }
      return;
    }
    if (mode === "drop") {
      await sleep(80);
      res.write(frame({ choices: [{ delta: { content: "半" } }] }));
      await sleep(20);
      res.destroy();
      return;
    }
    if (mode === "droponce") {
      const n = dropped.get(model) || 0;
      dropped.set(model, n + 1);
      if (n === 0) {
        await sleep(80);
        res.write(frame({ choices: [{ delta: { content: "半" } }] }));
        await sleep(20);
        res.destroy();
        return;
      }
      // 第二次落到下面的正常流，模拟一次瞬时断连后的恢复。
    }
    if (mode === "firstwait") {
      await sleep(40);
      res.write(frame({ choices: [{ delta: { content: "甲" } }] }));
      // 首字之后故意停 400ms，超过调用方给的 firstByteMs=100；
      // 正确的实现必须在首个增量到达时就把首字计时器拆掉。
      await sleep(400);
      res.write(frame({ choices: [{ delta: { content: "乙" }, finish_reason: "stop" }] }));
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    if (mode === "malformed") {
      res.write("data: {broken\n\n");
      await sleep(20);
      res.write("data: [DONE]\n\n");
      res.end();
      return;
    }
    if (mode === "streamerror") {
      res.write(frame({ choices: [{ delta: { content: "半" } }] }));
      await sleep(20);
      res.write(frame({ error: { message: "upstream cut" } }));
      res.end();
      return;
    }

    const ttft = mode === "slow" ? 2600 : mode === "fast" ? 80 : 30;
    const chunks = mode === "long" ? 120 : 12;
    await sleep(ttft);
    for (let i = 0; i < chunks; i += 1) {
      res.write(frame({ choices: [{ delta: { content: i === 0 ? "答" : "案" } }] }));
      await sleep(10);
    }
    res.write(frame({ choices: [{ delta: {}, finish_reason: "stop" }] }));
    res.write("data: [DONE]\n\n");
    res.end();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  return {
    port,
    url: "http://127.0.0.1:" + port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
