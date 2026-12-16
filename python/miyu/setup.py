"""一条命令把「本机侧」配好：

  1. 旧插件 llm-proxy.js 挪走（先备份，不删用户文件）
  2. OpenCode 本机服务挂上开机自启（systemd --user 优先，没有 user bus 就 XDG autostart）
  3. 中转守护进程挂上开机自启
  4. 打印一张「做了什么 / 没做成什么」的清单（失败就说原因，不装成功）

这不是安装器：扩展和运行时还是 install.py 的事。这里只处理「重启以后还在不在」。
"""

import json
import os
import shutil
import stat
import subprocess
import time
from pathlib import Path

from . import autostart

OC_PORT = 49375
OC_BIN_CANDIDATES = ("~/.opencode/bin/opencode",)
LEGACY_PLUGIN = "plugins/llm-proxy.js"
OC_UNIT = "opencode-miyu.service"
OC_DESKTOP = "miyu-opencode.desktop"


def _oc_bin():
    for raw in OC_BIN_CANDIDATES:
        p = Path(raw).expanduser()
        if p.is_file() and os.access(str(p), os.X_OK):
            return str(p)
    return shutil.which("opencode") or ""


def _oc_password(layout):
    p = layout.opencode_dir / "service.json"
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    if not isinstance(d, dict):
        return ""
    return str(d.get("password") or d.get("key") or "")


def clean_legacy_plugins(layout):
    """旧版 llm-proxy.js 挪到同目录的 .bak-时间。返回 (原路径, 备份路径) 或 None。"""
    src = layout.opencode_dir / "plugins" / "llm-proxy.js"
    if not src.is_file():
        return None
    dest = src.with_name(src.name + ".bak-" + time.strftime("%Y%m%d-%H%M%S"))
    os.replace(str(src), str(dest))
    return (str(src), str(dest))


def _write_private(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    try:
        os.chmod(str(path), stat.S_IRUSR | stat.S_IWUSR)
    except OSError:
        pass


def _oc_unit_text(layout, oc_bin):
    return (
        "[Unit]\n"
        "Description=OpenCode local server for Miyu (Xeno)\n"
        "After=network.target\n\n"
        "[Service]\n"
        "Type=simple\n"
        "WorkingDirectory=%h\n"
        "EnvironmentFile=%h/.config/opencode/miyu.env\n"
        "ExecStart=%s serve --hostname 127.0.0.1 --port %d\n"
        "Restart=on-failure\n"
        "RestartSec=3\n\n"
        "[Install]\n"
        "WantedBy=default.target\n"
    ) % (oc_bin, OC_PORT)


def enable_opencode(layout):
    """给 OpenCode 本机服务挂自启。没装 opencode 或没有 service.json 就返回 None。"""
    oc_bin = _oc_bin()
    pw = _oc_password(layout)
    if not oc_bin or not pw:
        return None
    env_file = layout.opencode_dir / "miyu.env"
    _write_private(env_file, "OPENCODE_SERVER_PASSWORD=%s\nOPENCODE_SERVER_USERNAME=opencode\n" % pw)
    if autostart._systemd_ok():
        unit = Path(layout.home) / ".config" / "systemd" / "user" / OC_UNIT
        unit.parent.mkdir(parents=True, exist_ok=True)
        unit.write_text(_oc_unit_text(layout, oc_bin), encoding="utf-8")
        autostart._run(["systemctl", "--user", "daemon-reload"])
        rc, out = autostart._run(["systemctl", "--user", "enable", OC_UNIT])
        return {"method": "systemd", "file": str(unit), "ok": rc == 0, "detail": out}
    # 没有 user bus：写一个 700 的启动脚本 + XDG autostart 条目。
    script = Path(layout.home) / ".local" / "share" / "miyu" / "opencode-serve.sh"
    _write_private(
        script,
        "#!/bin/sh\n"
        "export OPENCODE_SERVER_PASSWORD=%s\n"
        "export OPENCODE_SERVER_USERNAME=opencode\n"
        "exec %s serve --hostname 127.0.0.1 --port %d\n"
        % ("'" + pw.replace("'", "'\\''") + "'", "'" + oc_bin.replace("'", "'\\''") + "'", OC_PORT),
    )
    try:
        os.chmod(str(script), 0o700)
    except OSError:
        pass
    desk = Path(layout.home) / ".config" / "autostart" / OC_DESKTOP
    desk.parent.mkdir(parents=True, exist_ok=True)
    desk.write_text(
        "[Desktop Entry]\n"
        "Type=Application\n"
        "Name=OpenCode (Miyu)\n"
        "Comment=OpenCode 本机服务（Miyu 的本地模型线路）\n"
        "Exec=%s\n"
        "Terminal=false\n"
        "X-GNOME-Autostart-enabled=true\n" % script,
        encoding="utf-8",
    )
    return {"method": "xdg", "file": str(desk), "ok": True, "detail": ""}


def disable_opencode(layout):
    removed = []
    if autostart._systemd_ok():
        autostart._run(["systemctl", "--user", "disable", OC_UNIT])
    u = Path(layout.home) / ".config" / "systemd" / "user" / OC_UNIT
    if u.is_file():
        u.unlink()
        removed.append(str(u))
    d = Path(layout.home) / ".config" / "autostart" / OC_DESKTOP
    if d.is_file():
        d.unlink()
        removed.append(str(d))
    return removed


def run(layout):
    """把该挂的自启都挂上。返回 [(ok, 说明), ...]，不抛异常——每条失败都带原因。"""
    out = []
    got = clean_legacy_plugins(layout)
    if got:
        out.append((True, "旧插件已挪走：" + got[1]))
    else:
        out.append((True, "没有旧插件 llm-proxy.js（不用清）"))

    oc = enable_opencode(layout)
    if oc is None:
        out.append((True, "没装 OpenCode 或没配密码：跳过它的自启（不算错）"))
    else:
        out.append((oc["ok"], "OpenCode 自启：" + oc["method"] + " · " + oc["file"] + ("" if oc["ok"] else " · " + oc["detail"])))

    br = autostart.enable(layout)
    out.append((br["ok"], "中转自启：" + br["method"] + " · " + br["file"] + ("" if br["ok"] else " · " + br["detail"])))
    return out