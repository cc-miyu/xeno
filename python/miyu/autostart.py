"""开机自启：让本机中转在用户登录时自己起来。

优先 systemd --user（有 user bus 时）：
  ~/.config/systemd/user/miyu-bridge.service
没有 user bus（容器 / 精简桌面）就退回 XDG autostart：
  ~/.config/autostart/miyu-bridge.desktop
两条路都只写 $HOME 下的文件，不碰系统目录；关掉 = 删文件。
"""

import shutil
import subprocess
import sys
from pathlib import Path

UNIT = "miyu-bridge.service"
DESKTOP = "miyu-bridge.desktop"


def _systemd_ok():
    """systemctl --user 真的能用吗？不能就是容器没 user bus，别硬写 unit 装样子。"""
    if not shutil.which("systemctl"):
        return False
    try:
        done = subprocess.run(
            ["systemctl", "--user", "show-environment"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return done.returncode == 0


def _run(argv):
    try:
        done = subprocess.run(argv, capture_output=True, text=True, timeout=15)
        return done.returncode, (done.stdout + done.stderr).strip()
    except (OSError, subprocess.SubprocessError) as e:
        return 1, str(e)


def unit_path(home):
    return Path(home) / ".config" / "systemd" / "user" / UNIT


def desktop_path(home):
    return Path(home) / ".config" / "autostart" / DESKTOP


def unit_text(layout, py=None):
    # 不经过 miyu-sidebar 启动器：直接跑 -m miyu.server，PYTHONPATH 必须指向运行时目录。
    py = py or sys.executable or "python3"
    return (
        "[Unit]\n"
        "Description=Miyu local bridge (sidebar relay for Xeno)\n"
        "After=network.target\n\n"
        "[Service]\n"
        "Type=simple\n"
        "Environment=PYTHONPATH=%s\n"
        "ExecStart=%s -m miyu.server --daemon\n"
        "Restart=on-failure\n"
        "RestartSec=2\n\n"
        "[Install]\n"
        "WantedBy=default.target\n"
    ) % (layout.runtime_dir, py)


def desktop_text(layout):
    launcher = layout.bin_dir / "miyu-sidebar"
    if launcher.is_file():
        return (
            "[Desktop Entry]\n"
            "Type=Application\n"
            "Name=Miyu Bridge\n"
            "Comment=Miyu 本机中转（侧栏与终端命令的通道）\n"
            "Exec=%s daemon start\n"
            "Terminal=false\n"
            "X-GNOME-Autostart-enabled=true\n"
        ) % launcher
    # 还没装启动器：直接跑运行时模块。PYTHONPATH 必须写死在这条命令里。
    return (
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=Miyu Bridge\n"
        "Comment=Miyu 本机中转（侧栏与终端命令的通道）\n"
        "Exec=env PYTHONPATH=%s %s -m miyu daemon start\n"
        "Terminal=false\n"
        "X-GNOME-Autostart-enabled=true\n"
    ) % (layout.runtime_dir, sys.executable or "python3")


def enable(layout):
    """写自启项。返回 {'method': 'systemd'|'xdg', 'file': ..., 'ok': bool, 'detail': ...}。"""
    if _systemd_ok():
        p = unit_path(layout.home)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(unit_text(layout), encoding="utf-8")
        _run(["systemctl", "--user", "daemon-reload"])
        rc, out = _run(["systemctl", "--user", "enable", UNIT])
        return {"method": "systemd", "file": str(p), "ok": rc == 0, "detail": out}
    p = desktop_path(layout.home)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(desktop_text(layout), encoding="utf-8")
    return {"method": "xdg", "file": str(p), "ok": True, "detail": ""}


def disable(layout):
    """删掉自启项（系统服务也停用）。返回被删掉的文件列表。"""
    removed = []
    usable = _systemd_ok()
    if usable:
        _run(["systemctl", "--user", "disable", UNIT])
    p = unit_path(layout.home)
    if p.is_file():
        p.unlink()
        removed.append(str(p))
        if usable:
            _run(["systemctl", "--user", "daemon-reload"])
    d = desktop_path(layout.home)
    if d.is_file():
        d.unlink()
        removed.append(str(d))
    return removed


def status(layout):
    return {
        "usable": _systemd_ok(),
        "systemd": unit_path(layout.home).is_file(),
        "xdg": desktop_path(layout.home).is_file(),
    }