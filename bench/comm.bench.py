#!/usr/bin/env python3
"""本机中转客户端：keep-alive 直连 vs 每次新建 urllib 连接。

这是通讯链路的底座基准，不依赖 Firefox。跑法：
    PYTHONPATH=python python3 bench/comm.bench.py
"""
import json
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from miyu import client, config
from miyu.paths import Layout
from miyu.server import AsyncRelayServer, BridgeApp


class FakeHub:
    def bind(self, loop): pass
    def status(self): return {"ok": True, "attached": True, "pending": 0}
    async def call(self, cmd, body, timeout): return True, "ok"


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 200
    tmp = TemporaryDirectory()
    layout = Layout(tmp.name).ensure()
    app = BridgeApp(layout, 0, "tok")
    app.hub = FakeHub()
    srv = AsyncRelayServer(("127.0.0.1", 0), app, max_workers=2)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.2)
    config.save(layout.config_file, config.RelayConfig(port, "tok"))
    client._CONNS.clear()
    client._CONF_CACHE.clear()

    body = json.dumps({"cmd": "read", "timeout": 20}).encode("utf-8")
    url = "http://127.0.0.1:%d/call?token=%s" % (port, urllib.parse.quote("tok"))

    t0 = time.perf_counter()
    for _ in range(n):
        client.call(layout, "read", timeout=20)
    keep = time.perf_counter() - t0

    t0 = time.perf_counter()
    for _ in range(n):
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as res:
            res.read()
    naive = time.perf_counter() - t0

    print(json.dumps({
        "n": n,
        "keepalive_ms": round(keep * 1000, 2),
        "naive_ms": round(naive * 1000, 2),
        "per_call_keepalive_ms": round(keep * 1000 / n, 3),
        "per_call_naive_ms": round(naive * 1000 / n, 3),
        "speedup": round(naive / keep, 2),
    }, ensure_ascii=False))
    srv.shutdown()
    srv.server_close()
    tmp.cleanup()


if __name__ == "__main__":
    main()
