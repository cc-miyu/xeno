"""18.0 本机中转：单事件循环 HTTP/1.1 服务。

旧的 ThreadingHTTPServer 在 4GB 机器上会给每个 SSE 长连接留一条线程；浏览器
反复开关面板时线程堆栈和锁竞争都会抖。这一版用 asyncio.start_server：
- SSE 是一条轻任务，不再占线程；
- /call 用 Future 等待侧栏回复，不占线程；
- OCR 这种阻塞子进程只在线程池里跑，不堵事件循环；
- 收件队列仍有 1024 上限，慢客户端会反压，不会把内存吃穿。
"""

import argparse
import asyncio
import json
import os
import secrets
import socket
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import parse_qs, urlparse

from . import config as cfgmod
from . import contracts
from . import ocr
from .hub import AsyncHub
from .paths import Layout


DEFAULT_WORKERS = max(2, min(8, (os.cpu_count() or 4) * 2))
MAX_BODY = 16 * 1024 * 1024
MAX_HEAD = 32 * 1024
MAX_HEADERS = 64
KEEP_ALIVE_SEC = 30
SSE_PING_SEC = 60


def _json_bytes(obj):
    return json.dumps(obj, ensure_ascii=False).encode("utf-8")


def _http_head(code, content_type, length, close=False):
    reason = {
        200: "OK", 204: "No Content", 400: "Bad Request", 403: "Forbidden",
        404: "Not Found", 405: "Method Not Allowed", 411: "Length Required",
        413: "Payload Too Large", 431: "Request Header Fields Too Large",
        500: "Internal Server Error", 503: "Service Unavailable",
    }.get(code, "Error")
    conn = "close" if close else "keep-alive"
    return (
        "HTTP/1.1 %d %s\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %d\r\n"
        "Connection: %s\r\n\r\n" % (code, reason, content_type, length, conn)
    ).encode("utf-8")


class BridgeApp:
    def __init__(self, layout, port, token):
        self.layout = layout
        self.port = port
        self.token = token
        self.hub = AsyncHub()
        self.spec = contracts.relay()

    def auth(self, headers):
        # token 走请求头，不走 query。放进 URL 就会落进访问日志、shell 历史、
        # 代理记录和崩溃转储——本机环回也不代表没人看这些文件。
        got = str(headers.get("x-miyu-token") or "")
        # 没有 token 的桥不能当“本机免鉴权”放行；安装器必须生成 token。
        if not self.token:
            return False
        return secrets.compare_digest(got, self.token)


class AsyncRelayServer:
    """HTTP 服务外壳：serve_forever + shutdown。"""

    def __init__(self, addr, app, max_workers=None):
        self.app = app
        self.max_workers = max_workers
        self._sock = socket.create_server(addr, backlog=32, reuse_port=False)
        self._sock.setblocking(False)
        self.server_address = self._sock.getsockname()
        self._loop = None
        self._stop = None
        self._server = None
        self._closed = False
        self._pool = None

    # ---- 生命周期 -----------------------------------------------------
    def serve_forever(self):
        try:
            asyncio.run(self._serve())
        except KeyboardInterrupt:
            pass

    async def _serve(self):
        self._loop = asyncio.get_running_loop()
        self._stop = asyncio.Event()
        self.app.hub.bind(self._loop)
        self._pool = ThreadPoolExecutor(
            max_workers=int(self.max_workers or DEFAULT_WORKERS),
            thread_name_prefix="miyu-ocr",
        )
        self._loop.set_default_executor(self._pool)
        self._server = await asyncio.start_server(self._handle, sock=self._sock, backlog=32, limit=MAX_HEAD)
        try:
            await self._stop.wait()
        finally:
            self._server.close()
            await self._server.wait_closed()
            self._pool.shutdown(wait=False, cancel_futures=True)

    def shutdown(self):
        if self._loop is None or self._stop is None or self._loop.is_closed():
            return
        self._loop.call_soon_threadsafe(self._stop.set)

    def server_close(self):
        if self._closed:
            return
        self._closed = True
        # 事件循环还活着时，监听 socket 由 Server.close() 统一关闭；
        # 这里直接 close 会让 selector 拿到 -1 的 fd。只负责把循环停下来。
        if self._loop is not None and not self._loop.is_closed():
            self.shutdown()
            return
        try:
            self._sock.close()
        except OSError:
            pass

    # ---- HTTP ---------------------------------------------------------
    async def _read_request(self, reader):
        try:
            head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), KEEP_ALIVE_SEC)
        except asyncio.LimitOverrunError:
            return {"bad": 431}
        except (asyncio.IncompleteReadError, asyncio.TimeoutError, ConnectionError, OSError):
            return None
        if len(head) > MAX_HEAD:
            return {"bad": 431}
        lines = head.decode("latin-1").split("\r\n")
        try:
            method, target, version = lines[0].split(" ", 2)
        except ValueError:
            return None
        headers = {}
        for line in lines[1:]:
            if not line:
                continue
            if len(headers) >= MAX_HEADERS:
                return {"bad": 431}
            if ":" not in line:
                return None
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
        try:
            n = int(headers.get("content-length") or 0)
        except ValueError:
            return None
        if n < 0 or n > MAX_BODY:
            return {"bad": 413}
        body = b""
        if n:
            try:
                body = await asyncio.wait_for(reader.readexactly(n), KEEP_ALIVE_SEC)
            except (asyncio.IncompleteReadError, asyncio.TimeoutError, ConnectionError, OSError):
                return None
        close = version.upper() == "HTTP/1.0" or headers.get("connection", "").lower() == "close"
        return {"method": method, "target": target, "version": version, "headers": headers, "body": body, "close": close}

    async def _send(self, writer, code, obj, close=False):
        body = _json_bytes(obj)
        try:
            writer.write(_http_head(code, "application/json; charset=utf-8", len(body), close) + body)
            await writer.drain()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass

    async def _handle(self, reader, writer):
        # 本机小包很多：一条命令帧、一条回复、一个 SSE 帧。Nagle 会把
        # 这些小包攒着等 ACK，本地回环上也能凭空多出几十毫秒。中转只跑
        # 127.0.0.1，直接关掉 Nagle。
        try:
            sock = writer.get_extra_info("socket")
            if sock is not None:
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except (OSError, AttributeError):
            pass
        try:
            while True:
                req = await self._read_request(reader)
                if req is None:
                    return
                if req.get("bad"):
                    await self._send(writer, req["bad"], {"ok": False, "error": "请求头/体太大"}, True)
                    return
                try:
                    keep = await self._route(req, writer)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    # 路由里任何没预料的 ValueError/KeyError 都要变成明确的 500，
                    # 不能直接掐断连接让侧栏看到“网络错误”。
                    await self._send(writer, 500, {"ok": False, "error": "中转内部错误"}, True)
                    return
                if not keep or req["close"]:
                    return
        except asyncio.CancelledError:
            raise
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            return
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
                pass

    async def _route(self, req, writer):
        method = req["method"].upper()
        u = urlparse(req["target"])
        qs = parse_qs(u.query)
        spec = self.app.spec

        if method == "OPTIONS":
            try:
                writer.write(_http_head(204, "text/plain; charset=utf-8", 0))
                await writer.drain()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass
            return True

        if method == "GET" and u.path == spec["paths"]["status"]:
            if not self.app.auth(req["headers"]):
                await self._send(writer, 403, {"ok": False, "error": "bad token"}, True)
                return False
            await self._send(writer, 200, dict(self.app.hub.status(), version=1, product="miyu"))
            return True

        if method == "GET" and u.path == spec["paths"]["attach"]:
            if not self.app.auth(req["headers"]):
                await self._send(writer, 403, {"ok": False, "error": "bad token"}, True)
                return False
            await self._attach(writer)
            return False

        if method != "POST":
            await self._send(writer, 405, {"ok": False, "error": "method not allowed"})
            return True

        # 先鉴权再解析 body：不能让未授权请求把 16MB JSON 塞进解析器。
        if not self.app.auth(req["headers"]):
            await self._send(writer, 403, {"ok": False, "error": "bad token"})
            return True
        body = self._body(req["body"])

        # 端点不写字面量：/ocr 曾经是唯一一个绕过契约的路径，
        # 扩展侧也跟着写死，两边各一份，改契约时谁都发现不了。
        if u.path == spec["paths"]["ocr"]:
            try:
                lang = str(body.get("lang") or "")
                if isinstance(body.get("images"), list):
                    got = await asyncio.to_thread(ocr.recognize_many, body["images"], lang)
                    await self._send(writer, 200, {
                        "ok": True, "results": got["results"], "lang": got["lang"],
                    })
                else:
                    got = await asyncio.to_thread(ocr.recognize, str(body.get("image") or ""), lang)
                    await self._send(writer, 200, {"ok": True, "text": got["text"], "lang": got["lang"], "chars": got["chars"]})
                return True
            except ocr.OcrError as e:
                await self._send(writer, 503 if e.code == "E_NO_OCR" else 400, {
                    "ok": False, "code": e.code, "error": e.message, "langs": ocr.languages(),
                })
                return True

        if u.path == spec["paths"]["reply"]:
            self.app.hub.reply(str(body.get("id") or ""), body.get("ok") is True, body.get("text"))
            await self._send(writer, 200, {"ok": True})
            return True

        if u.path != spec["paths"]["call"]:
            await self._send(writer, 404, {"ok": False, "error": "no route"})
            return True

        cmd = str(body.get("cmd") or "").strip()
        if not cmd:
            await self._send(writer, 400, {"ok": False, "text": "空命令"})
            return True
        try:
            wait = float(body.get("timeout") or spec["defaultCallTimeoutSec"])
        except (TypeError, ValueError):
            wait = float(spec["defaultCallTimeoutSec"])
        # 请求体里的 timeout 不能无限大；本机桥的一条命令最多等 5 分钟。
        wait = min(300.0, max(0.001, wait))
        ok, text = await self.app.hub.call(cmd, body.get("body"), wait)
        await self._send(writer, 200, {"ok": ok, "text": text})
        return True

    async def _attach(self, writer):
        q, cid = self.app.hub.attach()
        try:
            writer.write(
                b"HTTP/1.1 200 OK\r\n"
                b"Content-Type: text/event-stream; charset=utf-8\r\n"
                b"Cache-Control: no-store\r\n"
                b"Connection: close\r\n\r\n"
            )
            writer.write(b": miyu bridge\n\n")
            await writer.drain()
            while True:
                try:
                    item = await asyncio.wait_for(q.get(), SSE_PING_SEC)
                except asyncio.TimeoutError:
                    writer.write(b": ping\n\n")
                    await writer.drain()
                    continue
                if item is None:
                    return
                # 命令经常成批到达（run 模式、终端连点）。一次 drain 写一批，
                # 比每条命令一次 write+drain 少很多 syscall 和浏览器 chunk。
                frames = [("data: " + json.dumps(item, ensure_ascii=False) + "\n\n").encode("utf-8")]
                for _ in range(63):
                    try:
                        nxt = q.get_nowait()
                    except asyncio.QueueEmpty:
                        break
                    if nxt is None:
                        writer.write(b"".join(frames))
                        await writer.drain()
                        return
                    frames.append(("data: " + json.dumps(nxt, ensure_ascii=False) + "\n\n").encode("utf-8"))
                writer.write(b"".join(frames))
                await writer.drain()
        except (asyncio.CancelledError, BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            self.app.hub.detach(cid)

    @staticmethod
    def _body(raw):
        try:
            obj = json.loads(raw.decode("utf-8") or "{}")
        except (UnicodeDecodeError, json.JSONDecodeError):
            return {}
        return obj if isinstance(obj, dict) else {}


def serve(layout, port=None, token=None, max_workers=None):
    conf = cfgmod.load(layout.config_file)
    port = int(port or conf.port)
    token = token if token is not None else conf.token
    app = BridgeApp(layout, port, token)
    return AsyncRelayServer(("127.0.0.1", port), app, max_workers=max_workers)


def main(argv=None):
    layout = Layout()
    layout.ensure()
    conf = cfgmod.load(layout.config_file)
    ap = argparse.ArgumentParser(prog="miyu-daemon")
    ap.add_argument("--port", type=int, default=conf.port)
    ap.add_argument("--token", default=conf.token)
    ap.add_argument("--daemon", action="store_true")
    ap.add_argument("--max-workers", type=int, default=0, help="OCR 线程池上限（固定小池，SSE 不占线程）")
    args = ap.parse_args(argv)
    srv = serve(layout, args.port, args.token, args.max_workers or None)
    if not args.daemon:
        print("miyu bridge on 127.0.0.1:%d" % args.port)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
