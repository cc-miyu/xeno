#!/usr/bin/env python3
"""Miyu {{VERSION}} 安装引导器：取运行时 → 校验版本 → 解包 → 交给 miyu install 去装扩展。"""

import argparse
import hashlib
import os
import shutil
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


def fetch(url, dest, sha):
    print("  · 取 " + url.rsplit("/", 1)[-1] + " …")
    req = urllib.request.Request(url, headers={"User-Agent": "Miyu-Installer/" + VERSION})
    with urllib.request.urlopen(req, timeout=90) as res, open(dest, "wb") as f:
        shutil.copyfileobj(res, f)
    h = hashlib.sha256()
    with open(dest, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    got = h.hexdigest()
    if sha and got != sha:
        os.unlink(dest)
        raise SystemExit("校验失败：期望 " + sha[:12] + "…，拿到 " + got[:12] + "…（下载被改过或没下全）")
    return dest


def assert_runtime(runtime):
    init = Path(runtime) / "miyu" / "__init__.py"
    if not init.is_file():
        raise SystemExit("运行时缺少 miyu/__init__.py，包不完整")
    text = init.read_text(encoding="utf-8")
    if '__version__ = "' + VERSION + '"' not in text:
        raise SystemExit("运行时版本不是 " + VERSION + "：包内 __init__.py 对不上，拒绝继续")
    print("  · 运行时版本 " + VERSION + " 已确认")


def safe_extract(tar, dest):
    base = str(dest.resolve())
    for member in tar.getmembers():
        name = member.name
        target = str((dest / name).resolve())
        if not target.startswith(base + os.sep) and target != base:
            raise SystemExit("压缩包里有越界路径：" + name)
        if member.issym() or member.islnk():
            raise SystemExit("压缩包里有链接：" + name)
    try:
        tar.extractall(dest, filter="data")
    except TypeError:
        tar.extractall(dest)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="install-" + VERSION)
    ap.add_argument("--xpi-file", default="", help="本地 XPI；不传则下载 XPI_URL")
    ap.add_argument("--force", action="store_true", help="Firefox 正在运行时也安装；装完必须完全退出再启动")
    args = ap.parse_args(argv)
    xpi_args = ["--xpi-url", XPI_URL, "--xpi-sha", XPI_SHA]
    if args.xpi_file:
        xpi = Path(args.xpi_file).expanduser()
        if not xpi.is_file():
            raise SystemExit("本地 XPI 不存在：" + str(xpi))
        xpi_args = ["--xpi-file", str(xpi)]
    if args.force:
        xpi_args.append("--force")

    print("Miyu " + VERSION + " 安装器")
    home = Path(os.environ.get("MIYU_HOME") or Path.home())
    data = home / ".local" / "share" / "miyu"
    data.mkdir(parents=True, exist_ok=True)
    runtime = data / "runtime"
    incoming = data / "runtime.new"
    backup = None

    with tempfile.TemporaryDirectory() as tmp:
        tar_path = str(Path(tmp) / "runtime.tar.gz")
        fetch(RUNTIME_URL, tar_path, RUNTIME_SHA)
        if incoming.exists():
            shutil.rmtree(incoming)
        incoming.mkdir(parents=True)
        with tarfile.open(tar_path, "r:gz") as tar:
            safe_extract(tar, incoming)
        assert_runtime(incoming)
        print("  · 新运行时已解到 " + str(incoming))

        # 先备份旧 runtime，再用同目录 rename 换入；同文件系统内 rename 是原子的，
        # 不会出现“旧 runtime 已删、新 runtime 还没到”的空窗。
        if runtime.exists():
            backup = data / ("runtime.bak-" + time.strftime("%Y%m%d-%H%M%S"))
            if backup.exists():
                shutil.rmtree(backup)
            runtime.rename(backup)
            print("  · 旧运行时备份到 " + str(backup))
        incoming.rename(runtime)

        env = dict(os.environ)
        env["PYTHONPATH"] = str(runtime) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
        code = subprocess.call(
            [sys.executable, "-m", "miyu", "install", *xpi_args],
            env=env,
        )
        if code != 0:
            # 装扩展失败就回滚运行时，不把用户留在“新运行时 + 旧扩展”的半截状态。
            shutil.rmtree(runtime, ignore_errors=True)
            if backup and backup.exists():
                backup.rename(runtime)
                print("  · 安装失败，运行时已回滚到旧版")
            raise SystemExit(code)

    print("")
    if not shutil.which("tesseract"):
        print("⚠ 本机没有 tesseract：新标签页 / about: 内部页没有正文，识屏仍只能走视觉模型。")
        print("  Arch / CachyOS 先跑：sudo pacman -S tesseract tesseract-data-chi_sim tesseract-data-eng")
    print("下一步：")
    print("  1) 完全退出 Firefox（含后台进程）再启动")
    print("  2) Alt+M 打开侧栏，选模型")
    print("  3) miyu-sidebar status 看中转与侧栏连接；配对不上就跑 miyu-sidebar doctor")
    if backup:
        print("  回滚：rm -rf " + str(runtime) + " && mv " + str(backup) + " " + str(runtime))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
