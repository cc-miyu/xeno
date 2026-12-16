from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler


PROBE_HTML = """<!doctype html>
<meta charset="utf-8">
<title>Miyu R5-A probe</title>
<script src="probe-page.js"></script>
"""

from .pages import ACTION_HTML, FRAME_HTML


class ProbeHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # 静音，报告里不需要每条 GET
        return

    def _send(self, code: int, body: bytes, ctype: str = "text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/hello":
            body = b"<!doctype html><title>MIYU_LOCAL_OK</title><p>MIYU_LOCAL_OK</p>"
            self._send(200, body, "text/html; charset=utf-8")
            return
        if path == "/action":
            self._send(200, ACTION_HTML.encode("utf-8"), "text/html; charset=utf-8")
            return
        if path == "/frame":
            self._send(200, FRAME_HTML.encode("utf-8"), "text/html; charset=utf-8")
            return
        self._send(404, b"not found")

    def do_POST(self):
        if self.path.split("?")[0] != "/r5a":
            self._send(404, b"not found")
            return
        try:
            n = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(n)
            payload = json.loads(body.decode("utf-8"))
            self.server.probe_result = payload  # type: ignore[attr-defined]
            self.server.probe_event.set()  # type: ignore[attr-defined]
            self._send(200, b"ok")
        except Exception:
            self._send(400, b"bad json")
