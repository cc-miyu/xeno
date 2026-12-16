from __future__ import annotations

import json
import os
import re
import signal
import subprocess
import time

from .common import truncate, which
from .paths import ROOT


def add_machine_check(r: Runner, machine: dict) -> None:
    cpu = machine.get("cpu", {})
    memory = machine.get("memory_mib", {})
    detail = "%s / %s / %s MB / %s" % (
        cpu.get("model") or cpu.get("Model name") or "CPU?",
        machine.get("gpu", ["GPU?"])[0] if machine.get("gpu") else "GPU?",
        memory.get("total", 0),
        machine.get("firefox_version") or "Firefox?",
    )
    r.add("硬件采集", "INFO", truncate(detail, 260), data=machine, required=False)


def run_host_bench(r: Runner) -> None:
    node = which("node")
    bench = ROOT / "bench" / "host.bench.mjs"
    if not node or not bench.exists():
        r.add("CPU facade 基准", "SKIP", "缺 node 或 bench/host.bench.mjs", required=False)
        return
    c = r.run("CPU facade 基准", [node, str(bench)], timeout=180, required=False, capture=True)
    if c.status == "PASS":
        try:
            data = json.loads(c.data.get("tail", ""))
            c.data["parsed"] = data
            c.detail = "%.0f ops/s，%s ms，%s 次" % (
                data.get("opsPerSec", 0), data.get("ms", 0), data.get("calls", 0))
        except Exception:
            pass


def run_gpu_probe(r: Runner, machine: dict) -> None:
    if not which("glxgears"):
        r.add("GPU 粗测", "SKIP", "没装 glxgears（可选 mesa-utils）", required=False)
        return
    env = dict(os.environ, vblank_mode="0")
    started = time.monotonic()
    p = subprocess.Popen(
        ["glxgears"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        env=env, start_new_session=True,
    )
    try:
        out, _ = p.communicate(timeout=6)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGTERM)
        except Exception:
            pass
        out, _ = p.communicate(timeout=3)
    fps = ""
    for line in (out or "").splitlines():
        m = re.search(r"(\d+(?:\.\d+)?)\s*FPS", line)
        if m:
            fps = m.group(1)
    status = "PASS" if fps else "SKIP"
    detail = ("glxgears %s FPS（6 秒粗测，不是 WebRender/侧栏 FPS）" % fps) if fps else \
             "glxgears 没给出 FPS；可能是无 DISPLAY 或没装 mesa-utils"
    r.add("GPU 粗测", status, detail, round(time.monotonic() - started, 2), required=False)
