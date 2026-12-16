import json
import stat

from . import __version__, client, config as cfgmod, deploy


def _ok(flag):
    return "✓" if flag else "✗"


def extension_state(profiles):
    for p, _ in profiles:
        xpi = p / "extensions" / (deploy.ADDON_ID + ".xpi")
        if not xpi.is_file():
            continue
        meta = p / "extensions.json"
        try:
            data = json.loads(meta.read_text(encoding="utf-8", errors="replace"))
        except (OSError, ValueError):
            return {"profile": p, "version": "?", "status": "unknown", "why": "还没启动过 Firefox，扩展没登记"}
        row = None
        for a in (data.get("addons") or []):
            if a.get("id") == deploy.ADDON_ID:
                row = a
                break
        if row is None:
            return {"profile": p, "version": "?", "status": "unknown", "why": "Firefox 还没认这份扩展（重开一次）"}
        active = bool(row.get("active")) and not row.get("userDisabled") and not row.get("appDisabled")
        why = []
        if row.get("userDisabled"):
            why.append("开关被关掉了")
        if row.get("appDisabled"):
            why.append("被 Firefox 判定为不适用")
        return {
            "profile": p,
            "version": str(row.get("version") or "?"),
            "status": "on" if active else "off",
            "why": "；".join(why) or ("已启用" if active else "没有激活"),
        }


def run(layout):
    checks = []
    checks.append(("运行时目录", layout.runtime_dir.is_dir(), str(layout.runtime_dir)))
    conf = cfgmod.load(layout.config_file)
    exists = layout.config_file.is_file()
    mode = stat.S_IMODE(layout.config_file.stat().st_mode) if exists else 0
    checks.append(("relay.json", exists and bool(conf.token), "%s（权限 %o，端口 %d）" % (layout.config_file, mode, conf.port)))

    st = client.status(layout, timeout=2)
    checks.append(("中转进程", st is not None, "127.0.0.1:%d" % conf.port))
    checks.append(("侧栏连接", bool(st and st.get("attached")), "打开 Miyu 面板即可连上" if st else "中转没起来"))

    profiles = deploy.discover_profiles(layout.home)
    hits = []
    for p, _ in profiles:
        xpi = p / "extensions" / (deploy.ADDON_ID + ".xpi")
        if xpi.is_file():
            hits.append(str(xpi))
    checks.append(("扩展文件", bool(hits), "%d 个配置里找到" % len(hits)))
    state = extension_state(profiles) if hits else None
    if state:
        # unknown 表示 Firefox 还没登记这份扩展，不能当成“已启用”；
        # 之前 != "off" 会把 unknown 也打成 ✓。
        on = state["status"] == "on"
        note = "v" + state["version"] + " · " + state["why"] if state["status"] != "unknown" else state["why"]
        if state["status"] == "off":
            note += " → 去 about:addons 把 Miyu 的开关打开；打不开就退出 Firefox 重装一次"
        checks.append(("扩展启用", on, note))
        known = state["version"] not in ("?", "unknown", "")
        if known:
            checks.append(("版本一致", state["version"] == __version__, "扩展 v" + state["version"] + " / 运行时 v" + __version__))

    agents = layout.opencode_dir / "AGENTS.md"
    text = agents.read_text(encoding="utf-8", errors="replace") if agents.is_file() else ""
    checks.append(("AGENTS.md", deploy.MARKER in text, str(agents)))

    launcher = layout.bin_dir / "miyu-sidebar"
    checks.append(("miyu-sidebar 命令", launcher.is_file(), str(launcher)))

    oc = layout.opencode_dir / "service.json"
    checks.append(("OpenCode 配置", oc.is_file(), str(oc)))

    print("Miyu " + __version__ + " 体检")
    for name, ok, note in checks:
        print("  " + _ok(ok) + " " + name + " · " + note)
    hard = [c for c in checks if c[0] in ("relay.json", "扩展文件", "扩展启用", "版本一致", "miyu-sidebar 命令", "中转进程")]
    bad = [c for c in hard if not c[1]]
    if bad:
        tips = {
            "中转进程": "跑 miyu-sidebar daemon start；起不来看 " + str(layout.log_file),
            "扩展文件": "重跑 python3 install.py",
            "扩展启用": "去 about:addons 打开开关；打不开就完全退出 Firefox 再跑一次安装器",
            "版本一致": "扩展和运行时不是同一版：完全退出 Firefox，重跑 python3 install.py 或 upgrade.py",
            "miyu-sidebar 命令": "重跑 python3 install.py",
            "relay.json": "重跑 python3 install.py",
        }
        print("")
        for name, _, _ in bad:
            print("  → " + tips.get(name, "重跑 python3 install.py"))
        return 1
    if not st.get("attached"):
        print("\n中转在线；侧栏还没连。打开 Firefox 按 Alt+M，面板启动时会自己拨过来。")
        return 0
    print("\n全通了：中转在线，侧栏已连上。")
    return 0
