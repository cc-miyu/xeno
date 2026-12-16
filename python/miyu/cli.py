import argparse
import sys

from . import __version__, client, protocol, deploy
from .paths import Layout

VERBS = (
    "read", "wait", "click", "type", "press", "scroll", "back", "open", "tab",
    "eval", "html", "fetch", "search",
    # 协议解析器已经支持这五个动词，CLI 顶层却漏了；结果 `miyu-sidebar act`
    # 这类合法命令会被判成“不认识”，只有 run 子命令能绕过。
    "act", "query", "storage", "clip", "data",
)


def _layout():
    return Layout()


def _run_verb(layout, verb, args):
    body = ""
    if verb in ("eval", "html"):
        if args:
            cmd = verb + " " + " ".join(args)
        else:
            cmd = verb
            body = sys.stdin.read()
    else:
        if not args and verb not in ("read", "wait", "back", "tab"):
            print(protocol.spec()["verbs"][0]["usage"], file=sys.stderr)
        cmd = verb + ((" " + " ".join(args)) if args else "")
    try:
        tool, parsed = protocol.parse(cmd, body)
    except protocol.CommandError as e:
        print(str(e), file=sys.stderr)
        return 2
    try:
        res = client.call(layout, cmd, body or None, timeout=30)
    except client.DaemonDown as e:
        print(str(e), file=sys.stderr)
        return 3
    ok = bool(res.get("ok"))
    text = str(res.get("text") or "")
    print(text if text else ("（%s 没有输出）" % tool))
    return 0 if ok else 1


def _run_batch(layout, lines):
    """一次进程里按顺序跑多行命令，复用同一个中转连接。

    行的语法和单条命令完全一样：
        read --compact
        click 12
        type 3 你好 enter
    任何一步失败就停，避免在错误状态上继续点。
    """
    rows = [ln.strip() for ln in lines if ln.strip() and not ln.strip().startswith("#")]
    if not rows:
        print("run 需要从 stdin 传命令，一行一条", file=sys.stderr)
        return 2
    for i, cmd in enumerate(rows, 1):
        print("### " + cmd)
        try:
            tool, args = protocol.parse(cmd)
        except protocol.CommandError as e:
            print(str(e), file=sys.stderr)
            return 2
        try:
            res = client.call(layout, cmd, timeout=30)
        except client.DaemonDown as e:
            print(str(e), file=sys.stderr)
            return 3
        text = str(res.get("text") or "")
        print(text if text else ("（%s 没有输出）" % tool))
        if not res.get("ok"):
            print("（第 %d 步失败，后面不再执行）" % i, file=sys.stderr)
            return 1
    return 0


def _status(layout):
    st = client.status(layout, timeout=2)
    if not st:
        print("中转：没起来（跑 miyu daemon start）")
        return 1
    print("中转：在线 · 127.0.0.1:%d" % _port(layout))
    print("侧栏：" + ("已连上" if st.get("attached") else "没连（打开 Firefox 的 Miyu 面板就会连）"))
    print("在途：%d" % int(st.get("pending") or 0))
    return 0


def _port(layout):
    from . import config as cfgmod
    return cfgmod.load(layout.config_file).port


def _daemon(layout, action):
    if action == "start":
        ok = client.start(layout)
        print("起好了 · 127.0.0.1:%d" % _port(layout) if ok else "没起来，看 " + str(layout.log_file))
        return 0 if ok else 1
    if action == "stop":
        ok = client.stop(layout)
        print("停了" if ok else "还在跑")
        return 0 if ok else 1
    return _status(layout)


def _doctor(layout):
    from . import doctor
    return doctor.run(layout)


def _autostart(layout, action):
    from . import autostart
    if action in ("on", "enable"):
        got = autostart.enable(layout)
        print(("开机自启已设：" if got["ok"] else "没设上：") + got["method"] + " · " + got["file"])
        if not got["ok"] and got.get("detail"):
            print("  原因：" + got["detail"])
        return 0 if got["ok"] else 1
    if action in ("off", "disable"):
        removed = autostart.disable(layout)
        print("已关掉开机自启：" + ("、".join(removed) if removed else "本来就没设"))
        return 0
    st = autostart.status(layout)
    if st["systemd"]:
        print("开机自启（中转）：systemd --user 已写 · " + str(autostart.unit_path(layout.home)))
    elif st["xdg"]:
        print("开机自启（中转）：XDG autostart 已写 · " + str(autostart.desktop_path(layout.home)))
    else:
        print("开机自启（中转）：没设（跑 miyu-sidebar autostart on）")
    print("这台机器 systemctl --user " + ("能用" if st["usable"] else "用不了（没 user bus，会走 XDG autostart）"))
    return 0


def _setup(layout):
    from . import setup
    rows = setup.run(layout)
    for good, msg in rows:
        print(("  ✓ " if good else "  ✗ ") + msg)
    return 0 if all(g for g, _ in rows) else 1


def _install(args):
    try:
        res = deploy.install(
            home=args.home,
            xpi_url=args.xpi_url,
            xpi_sha=args.xpi_sha,
            xpi_file=args.xpi_file,
            port=args.port,
            force=getattr(args, "force", False),
            privileged=getattr(args, "privileged", False),
        )
    except deploy.DeployError as e:
        print(str(e), file=sys.stderr)
        return 4
    print(deploy.summary(res))
    layout = Layout(args.home)
    started = client.start(layout)
    print("  · 中转 " + ("已起 · 127.0.0.1:" + str(_port(layout)) if started else "没起来：看 " + str(layout.log_file)))
    from . import autostart
    got = autostart.enable(layout)
    print("  · 开机自启 " + ("已设（" + got["method"] + "）" if got["ok"] else "没设上：" + str(got.get("detail") or "")))
    print("")
    print("体检：miyu-sidebar doctor")
    print("重开 Firefox 之后按 Alt+M；终端命令用 miyu-sidebar read / miyu-sidebar status")
    return 0 if started else 1


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    layout = _layout()

    if not argv:
        print("miyu-sidebar " + __version__)
        print("用法：" + protocol.usage())
        print("另有：miyu-sidebar run（stdin 一次跑多条） | miyu-sidebar status | miyu-sidebar daemon start|stop|status | miyu-sidebar doctor | miyu-sidebar autostart on|off|status | miyu-sidebar setup | miyu-sidebar install --help")
        return 0

    head = argv[0]
    if head in ("-h", "--help", "help"):
        print("用法：" + protocol.usage())
        print("另有：miyu-sidebar run（stdin 一次跑多条） | miyu-sidebar status | miyu-sidebar daemon start|stop|status | miyu-sidebar doctor | miyu-sidebar install | miyu-sidebar version")
        return 0
    if head in ("version", "-V", "--version"):
        print("miyu " + __version__)
        return 0
    if head == "status":
        return _status(layout)
    if head == "doctor":
        return _doctor(layout)
    if head == "autostart":
        return _autostart(layout, argv[1] if len(argv) > 1 else "status")
    if head == "setup":
        return _setup(layout)
    if head == "run":
        return _run_batch(layout, sys.stdin.read().splitlines())
    if head == "daemon":
        return _daemon(layout, argv[1] if len(argv) > 1 else "status")
    if head == "install":
        ap = argparse.ArgumentParser(prog="miyu install")
        ap.add_argument("--xpi-url", default="")
        ap.add_argument("--xpi-sha", default="")
        ap.add_argument("--xpi-file", default="")
        ap.add_argument("--port", type=int, default=0)
        ap.add_argument("--home", default="")
        ap.add_argument("--force", action="store_true")
        ap.add_argument("--privileged", action="store_true", help="装带 experiment API 的特权版（dist-priv；只开发者版/Nightly 生效）")
        return _install(ap.parse_args(argv[1:]))
    if head in VERBS:
        return _run_verb(layout, head, argv[1:])

    print("不认识：「" + head + "」", file=sys.stderr)
    print("用法：" + protocol.usage(), file=sys.stderr)
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
