#!/usr/bin/env python3
"""Miyu {{VERSION}} 升级器：备份旧运行时 → 下载/校验 → 原子换 runtime → 装 xpi → 起中转 → doctor。"""

import argparse
import hashlib
import os
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.request
from pathlib import Path

VERSION = "{{VERSION}}"
RUNTIME_URL = "{{RUNTIME_URL}}"
RUNTIME_SHA = "{{RUNTIME_SHA}}"
XPI_URL = "{{XPI_URL}}"
XPI_SHA = "{{XPI_SHA}}"
ADDON = "miyu-sidebar@local"


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(url, dest, want):
    if not url:
        raise SystemExit("没有给下载地址：传 --runtime-url / --xpi-url，或用带地址的生成版")
    print("  · 取 " + url.rsplit("/", 1)[-1] + " …")
    req = urllib.request.Request(url, headers={"User-Agent": "Miyu-Upgrade/" + VERSION})
    with urllib.request.urlopen(req, timeout=90) as res, open(dest, "wb") as f:
        shutil.copyfileobj(res, f)
    got = sha256(dest)
    if want and got.lower() != want.lower():
        os.unlink(dest)
        raise SystemExit("校验失败：期望 " + want[:12] + "…，拿到 " + got[:12] + "…")
    return dest


def safe_extract(tar, dest):
    base = str(dest.resolve())
    for member in tar.getmembers():
        target = str((dest / member.name).resolve())
        if not target.startswith(base + os.sep) and target != base:
            raise SystemExit("压缩包越界：" + member.name)
        if member.issym() or member.islnk():
            raise SystemExit("压缩包带链接：" + member.name)
    try:
        tar.extractall(dest, filter="data")
    except TypeError:
        tar.extractall(dest)


def firefox_running():
    try:
        out = subprocess.run(["ps", "-eo", "args="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    hits = []
    for line in out.splitlines():
        args = line.strip()
        head = os.path.basename(args.split(None, 1)[0]) if args else ""
        if head in ("firefox", "firefox-bin", "firefox-developer-edition", "firefox-esr") or "org.mozilla.firefox" in args:
            hits.append(args[:120])
    return hits


def profiles(home):
    roots = [home / ".config" / "mozilla" / "firefox", home / ".mozilla" / "firefox"]
    out = []
    for root in roots:
        ini = root / "profiles.ini"
        if not ini.is_file():
            continue
        for line in ini.read_text(encoding="utf-8", errors="replace").splitlines():
            if line.startswith("Path="):
                p = line.split("=", 1)[1].strip()
                cand = root / p if not p.startswith("/") else Path(p)
                if cand.is_dir() and cand not in out:
                    out.append(cand)
    return out


def old_version(runtime):
    f = runtime / "miyu" / "__init__.py"
    try:
        m = re.search(r'__version__\s*=\s*["\']([^"\']+)', f.read_text(encoding="utf-8"))
        return m.group(1) if m else "unknown"
    except OSError:
        return "absent"


def stop_daemon(data):
    pidf = data / "daemon.pid"
    try:
        pid = int(pidf.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.kill(pid, sig)
        except OSError:
            return
        time.sleep(0.2)


def main():
    ap = argparse.ArgumentParser(prog="miyu-upgrade")
    ap.add_argument("--runtime-url", default=RUNTIME_URL)
    ap.add_argument("--runtime-sha", default=RUNTIME_SHA)
    ap.add_argument("--xpi-url", default=XPI_URL)
    ap.add_argument("--xpi-sha", default=XPI_SHA)
    ap.add_argument("--home", default="")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--force", action="store_true", help="Firefox 没关也继续（重启后才生效）")
    ap.add_argument("--no-start", action="store_true")
    ap.add_argument("--keep-backup", action="store_true")
    args = ap.parse_args()

    home = Path(args.home).expanduser() if args.home else Path(os.environ.get("MIYU_HOME") or Path.home())
    data = home / ".local" / "share" / "miyu"
    runtime = data / "runtime"
    cur = old_version(runtime)
    print("Miyu 升级器 · 当前 " + cur + " → " + VERSION)
    if cur == VERSION:
        print("已经是 " + VERSION + "，不重复覆盖。要修复就删 runtime 再跑。")
        return 0
    if firefox_running() and not args.force:
        raise SystemExit("Firefox 还开着。完全退出后再跑；确认退出可看 pgrep -a firefox。")

    data.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = data / ("runtime.bak-" + stamp)
    xpi_backups = []
    with tempfile.TemporaryDirectory(prefix="miyu-up-") as tmp:
        tmp = Path(tmp)
        tar_path = tmp / "runtime.tar.gz"
        xpi_path = tmp / "miyu.xpi"
        fetch(args.runtime_url, tar_path, args.runtime_sha)
        fetch(args.xpi_url, xpi_path, args.xpi_sha)
        new_runtime = tmp / "runtime"
        new_runtime.mkdir()
        with tarfile.open(tar_path, "r:gz") as tar:
            safe_extract(tar, new_runtime)
        print("  · 运行时已解到临时目录")

        # 备份现有扩展文件；安装失败按原字节还原。
        for p in profiles(home):
            f = p / "extensions" / (ADDON + ".xpi")
            if f.is_file():
                dst = tmp / ("xpi-" + p.name + ".bak")
                shutil.copyfile(f, dst)
                xpi_backups.append((f, dst))
        stop_daemon(data)
        had_old = runtime.exists()
        if had_old:
            runtime.rename(backup)
            print("  · 旧运行时备份到 " + backup.name)
        try:
            shutil.copytree(new_runtime, runtime)
        except Exception as e:
            print("  ! 新运行时落位失败：" + str(e))
            shutil.rmtree(runtime, ignore_errors=True)
            if had_old and backup.exists():
                backup.rename(runtime)
            return 7
        print("  · 新运行时落位 " + str(runtime))

        env = dict(os.environ)
        env["MIYU_HOME"] = str(home)
        env["PYTHONPATH"] = str(runtime) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
        cmd = [sys.executable, "-m", "miyu", "install", "--xpi-file", str(xpi_path), "--force"]
        if args.port:
            cmd += ["--port", str(args.port)]
        code = subprocess.call(cmd, env=env)
        if code != 0:
            print("  ! 安装器失败，回滚")
            shutil.rmtree(runtime, ignore_errors=True)
            if backup.exists():
                backup.rename(runtime)
            for target, src in xpi_backups:
                shutil.copyfile(src, target)
            return code
        if args.no_start:
            subprocess.call([sys.executable, "-m", "miyu", "daemon", "stop"], env=env)
        else:
            subprocess.call([sys.executable, "-m", "miyu", "daemon", "start"], env=env)
        print("")
        print("升级完成：")
        print("  · " + cur + " → " + VERSION)
        print("  · 运行时 " + str(runtime))
        if backup.exists():
            print("  · 旧运行时 " + str(backup))
            if not args.keep_backup:
                print("  · 确认稳定后可删旧备份：" + str(backup))
        print("  · 下一步完全退出 Firefox 再开，Alt+M；miyu-sidebar doctor 体检")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
