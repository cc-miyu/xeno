from __future__ import annotations

import os
import re
import shutil
from pathlib import Path

from .common import find_firefox, run_capture, which
from .paths import ROOT


def os_release() -> dict:
    out = {}
    for p in ("/etc/os-release", "/usr/lib/os-release"):
        try:
            for line in Path(p).read_text(encoding="utf-8", errors="replace").splitlines():
                if "=" in line:
                    k, v = line.split("=", 1)
                    out[k] = v.strip().strip('"')
            break
        except Exception:
            continue
    return out


def meminfo() -> dict:
    out = {}
    try:
        for line in Path("/proc/meminfo").read_text(encoding="utf-8").splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                out[k] = v.strip()
    except Exception:
        pass
    return out


def kb(value: str) -> int:
    try:
        return int(str(value).split()[0])
    except Exception:
        return 0


def collect_machine(firefox_arg: str | None) -> dict:
    osr = os_release()
    mem = meminfo()
    cpu = {}
    try:
        text = Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="replace")
        m = re.search(r"model name\s*:\s*(.+)", text)
        cpu["model"] = m.group(1).strip() if m else ""
        cpu["logical"] = len(re.findall(r"^processor\s*:", text, re.M))
    except Exception:
        pass
    lscpu = run_capture(["lscpu"], timeout=10)[1]
    if lscpu:
        for key in ("Model name", "CPU(s)", "Thread(s) per core", "Core(s) per socket",
                    "CPU max MHz", "CPU min MHz", "L3 cache"):
            m = re.search(r"^%s:\s*(.+)$" % re.escape(key), lscpu, re.M)
            if m:
                cpu[key] = m.group(1).strip()
    gpu = []
    lspci = run_capture(["lspci", "-nn"], timeout=10)[1]
    for line in lspci.splitlines():
        if re.search(r"(VGA|3D|Display)", line, re.I):
            gpu.append(line.strip())
    glx = run_capture(["glxinfo", "-B"], timeout=15)
    glx_info = {}
    for line in glx[1].splitlines():
        if ":" in line:
            k, v = line.split(":", 1)
            if re.search(r"OpenGL|renderer|vendor|version|device", k, re.I):
                glx_info[k.strip()] = v.strip()
    vainfo = run_capture(["vainfo"], timeout=10)[1]
    va_lines = [x.strip() for x in vainfo.splitlines()
                if re.search(r"driver version|VAProfile|VAEntrypoint", x, re.I)]
    versions = {}
    for name, cmd in (("node", ["node", "--version"]), ("npm", ["npm", "--version"]),
                      ("python3", ["python3", "--version"])):
        p = which(cmd[0])
        if p:
            rc, out, err = run_capture([p, *cmd[1:]], timeout=10)
            versions[name] = (out or err).strip()
        else:
            versions[name] = ""
    firefox = find_firefox(firefox_arg) or ""
    ff_version = ""
    if firefox:
        rc, out, err = run_capture([firefox, "--version"], timeout=15)
        ff_version = (out or err).strip()
    total = kb(mem.get("MemTotal", "0"))
    avail = kb(mem.get("MemAvailable", "0"))
    swap_total = kb(mem.get("SwapTotal", "0"))
    swap_free = kb(mem.get("SwapFree", "0"))
    try:
        disk = shutil.disk_usage(str(ROOT))
        disk_info = {"total_gib": round(disk.total / (1024 ** 3), 1),
                     "free_gib": round(disk.free / (1024 ** 3), 1)}
    except Exception:
        disk_info = {}
    return {
        "os": osr.get("PRETTY_NAME") or osr.get("NAME") or "Linux",
        "os_id": osr.get("ID", ""),
        "kernel": os.uname().release,
        "arch": os.uname().machine,
        "cpu": cpu,
        "memory_mib": {"total": round(total / 1024), "available": round(avail / 1024),
                       "swap_total": round(swap_total / 1024), "swap_free": round(swap_free / 1024)},
        "gpu": gpu,
        "glx": glx_info,
        "vainfo": va_lines[:12],
        "firefox": firefox,
        "firefox_version": ff_version,
        "versions": versions,
        "disk": disk_info,
    }
