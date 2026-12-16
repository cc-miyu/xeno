from __future__ import annotations

import json
import os
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

from .common import find_firefox, read_json, run_capture, shell_join, truncate, which
from .paths import ROOT
from .pages import PROBE_BG, PROBE_PAGE
from .probe import PROBE_HTML, ProbeHandler


def find_browser_tools(args) -> tuple[list[str] | None, str | None, str]:
    firefox = find_firefox(args.firefox)
    if not firefox:
        return None, None, "没找到 Firefox；用 --firefox /path/to/firefox 指定"
    if args.web_ext:
        web_ext = [args.web_ext]
    else:
        found = which("web-ext")
        if found:
            web_ext = [found]
        elif args.no_npx:
            return None, firefox, "没找到 web-ext；装 web-ext，或去掉 --no-npx 让脚本用 npx"
        else:
            npx = which("npx")
            if not npx:
                return None, firefox, "没找到 web-ext 或 npx"
            web_ext = [npx, "--yes", "web-ext@10.9.0"]
    return web_ext, firefox, ""


def sample_firefox(stop: threading.Event, box: dict) -> None:
    """在真实 Firefox 跑 probe 时采它的 RSS/CPU，不侵入浏览器进程。"""
    peak_rss = 0
    peak_cpu = 0.0
    samples = 0
    while not stop.wait(1.0):
        rc, out, _ = run_capture(["ps", "-eo", "rss=,pcpu=,comm="], timeout=5)
        if rc != 0:
            continue
        rss = 0
        cpu = 0.0
        seen = 0
        for line in out.splitlines():
            parts = line.split()
            if len(parts) < 3:
                continue
            if "firefox" not in " ".join(parts[2:]).lower():
                continue
            try:
                rss += int(parts[0])
                cpu += float(parts[1])
                seen += 1
            except Exception:
                pass
        if seen:
            samples += 1
            peak_rss = max(peak_rss, rss)
            peak_cpu = max(peak_cpu, cpu)
    box.update({
        "samples": samples,
        "peak_rss_mib": round(peak_rss / 1024, 1),
        "peak_cpu_pct": round(peak_cpu, 1),
        "note": "ps 采样的是 firefox 进程总和，含 headless 渲染/侧栏页",
    })


def run_browser_probe(r: Runner, args, machine: dict) -> None:
    if args.no_browser:
        r.add("真实 Firefox 扩展", "FAIL" if args.require_browser else "SKIP",
              "按 --no-browser 跳过；这不是完整 R5-A", required=True)
        return
    web_ext, firefox, why = find_browser_tools(args)
    if not web_ext or not firefox:
        r.add("真实 Firefox 扩展", "FAIL" if args.require_browser else "SKIP", why, required=True)
        return
    dist = ROOT / "dist"
    if r.build_ok is False:
        r.add("真实 Firefox 扩展", "FAIL", "构建失败，不能用旧 dist 冒充当前源码")
        return
    if not (dist / "manifest.json").exists():
        r.add("真实 Firefox 扩展", "FAIL", "缺 dist/manifest.json；先构建")
        return

    temp = Path(tempfile.mkdtemp(prefix="miyu-r5a-"))
    proc = None
    server = None
    try:
        ext = temp / "ext"
        shutil.copytree(dist, ext)
        manifest = read_json(ext / "manifest.json")
        bg = manifest.setdefault("background", {})
        scripts = bg.setdefault("scripts", [])
        if "probe-bg.js" not in scripts:
            scripts.insert(0, "probe-bg.js")
        (ext / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
        (ext / "probe.html").write_text(PROBE_HTML, encoding="utf-8")
        (ext / "probe-bg.js").write_text(PROBE_BG, encoding="utf-8")

        server = ThreadingHTTPServer(("127.0.0.1", 0), ProbeHandler)
        server.daemon_threads = True  # type: ignore[attr-defined]
        server.probe_result = None  # type: ignore[attr-defined]
        server.probe_event = threading.Event()  # type: ignore[attr-defined]
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        (ext / "probe-page.js").write_text(PROBE_PAGE.replace("__PORT__", str(port)), encoding="utf-8")

        log_path = r.log_dir / "真实-firefox.log"
        profile = temp / "firefox-profile"
        profile.mkdir()
        command = [*web_ext, "run", "--source-dir", str(ext), "--firefox", firefox,
                   "--firefox-profile", str(profile),
                   "--start-url", "about:blank", "--no-reload"]
        if not args.headed:
            command.append("--args=-headless")
        print("       $ %s" % shell_join(command))
        with log_path.open("w", encoding="utf-8") as log:
            log.write("$ " + shell_join(command) + "\n\n")
            log.flush()
            proc = subprocess.Popen(
                command, cwd=str(ROOT), stdout=log, stderr=subprocess.STDOUT,
                text=True, start_new_session=True,
                env=dict(os.environ, **({"MOZ_HEADLESS": "1"} if not args.headed else {})),
            )
            sample_stop = threading.Event()
            sample_box: dict = {}
            sampler = None
            if r and which("ps"):
                sampler = threading.Thread(target=sample_firefox, args=(sample_stop, sample_box), daemon=True)
                sampler.start()
            deadline = time.time() + args.probe_timeout
            while time.time() < deadline and not server.probe_event.is_set():  # type: ignore[attr-defined]
                if proc.poll() is not None:
                    break
                time.sleep(0.2)
            sample_stop.set()
            if sampler:
                sampler.join(timeout=1.5)
            if not server.probe_event.is_set():  # type: ignore[attr-defined]
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-1600:]
                r.add("真实 Firefox 扩展", "FAIL",
                      "%.0fs 内没收到 probe 回执；firefox/web-ext 输出见日志"
                      % args.probe_timeout, command=shell_join(command), log=str(log_path),
                      data={"tail": tail})
                return
            result = server.probe_result or {}  # type: ignore[attr-defined]
            result["resources"] = sample_box
            fetch_text = str((result.get("fetch") or {}).get("text") or "")
            sidebar = result.get("sidebar") or {}
            acts = result.get("actions") or {}
            need = ("read", "click", "type", "wait", "frame", "scroll", "proof")
            action_ok = all((acts.get(k) or {}).get("ok") for k in need)
            values = result.get("values") or {}
            ok = (not result.get("error") and "MIYU_LOCAL_OK" in fetch_text
                  and str(sidebar.get("status")) == "complete"
                  and "sidebar.html" in str(sidebar.get("url") or "")
                  and action_ok
                  and values.get("clicked") == 1 and values.get("typed") == "miyu-e2e"
                  and values.get("late") is True and values.get("frame") == 1
                  and isinstance(values.get("scrolled"), (int, float)) and values.get("scrolled") > 0)
            detail = "fetch=%s sidebar=%s actions=%s/%s values=%s %s" % (
                "ok" if "MIYU_LOCAL_OK" in fetch_text else "bad",
                sidebar.get("status") or "?",
                sum(1 for k in need if (acts.get(k) or {}).get("ok")), len(need),
                truncate(json.dumps(values, ensure_ascii=False), 160),
                truncate(result.get("error") or "", 160),
            )
            r.add("真实 Firefox 扩展", "PASS" if ok else "FAIL", detail,
                  command=shell_join(command), log=str(log_path), data=result)
    except Exception as e:
        r.add("真实 Firefox 扩展", "FAIL", "probe 起不来：%s" % truncate(str(e), 220))
    finally:
        if proc and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except Exception:
                pass
            try:
                proc.wait(timeout=5)
            except Exception:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except Exception:
                    pass
        if server:
            server.shutdown()
            server.server_close()
        shutil.rmtree(temp, ignore_errors=True)
