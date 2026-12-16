import configparser
import hashlib
import io
import json
import os
import re
import shutil
import signal
import subprocess
import time
import socket
import urllib.request
import zipfile
from pathlib import Path

from . import config as cfgmod
from .paths import Layout

ADDON_ID = "miyu-sidebar@local"
MARKER = "## 浏览器（Miyu 侧栏）"
PORT_RANGE = (1024, 65535)

AGENTS_BLOCK = """
## 浏览器（Miyu 侧栏）

要操作 Firefox 的当前页面时，直接跑一行命令（不要自己写 curl / 不要假装读过页面）：

```bash
miyu-sidebar read --compact            # 轻读：页面身份 + 可点元素（编号跨帧稳定）
miyu-sidebar read --max-chars 2000     # 需要正文时再读，别每轮塞整页
miyu-sidebar click 12                  # 点完直接带回 URL/标题/新增文字 diff
miyu-sidebar type 3 你好 enter          # 填字并提交
miyu-sidebar wait --text 加载完成 --timeout 5s
miyu-sidebar wait --selector '#result' --timeout 5s
miyu-sidebar open https://example.com
miyu-sidebar tab list
miyu-sidebar fetch https://example.com
```

批量动作走一次进程、一个中转连接，一行一条，失败即停：

```bash
printf 'read --compact\nclick 12\ntype 3 你好 enter\n' | miyu-sidebar run
```

结果会原样打回终端。`miyu-sidebar status` 看中转和侧栏是否都在线。
"""


class DeployError(RuntimeError):
    pass


def sha256_of(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def download(url, dest, sha=""):
    dest = Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": "Miyu-Installer/9"})
    tmp = str(dest) + ".part"
    with urllib.request.urlopen(req, timeout=60) as res, open(tmp, "wb") as f:
        shutil.copyfileobj(res, f)
    if sha:
        got = sha256_of(tmp)
        if got.lower() != str(sha).lower():
            os.unlink(tmp)
            raise DeployError("下载校验失败：期望 " + str(sha)[:12] + "…，拿到 " + got[:12] + "…")
    os.replace(tmp, dest)
    return dest


def rewrite_xpi(xpi_bytes, seed):
    src = zipfile.ZipFile(io.BytesIO(xpi_bytes))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for item in src.infolist():
            if item.filename == "seed.json":
                continue
            dst.writestr(item, src.read(item.filename))
        dst.writestr("seed.json", json.dumps(seed, ensure_ascii=False, indent=1))
    return out.getvalue()


def _ini_profiles(path):
    ini = path / "profiles.ini"
    if not ini.is_file():
        return []
    cp = configparser.ConfigParser()
    cp.read(str(ini), encoding="utf-8")
    out = []
    for sec in cp.sections():
        if not sec.lower().startswith("profile"):
            continue
        raw = cp.get(sec, "Path", fallback="").strip()
        if not raw:
            continue
        rel = cp.get(sec, "IsRelative", fallback="1") == "1"
        p = (path / raw) if rel else Path(raw)
        if p.is_dir():
            out.append((p, cp.get(sec, "Name", fallback=p.name)))
    return out


def discover_profiles(home):
    home = Path(home)
    found = []
    seen = set()
    for root in (home / ".config" / "mozilla" / "firefox", home / ".mozilla" / "firefox"):
        for p, name in _ini_profiles(root):
            key = str(p.resolve())
            if key not in seen:
                seen.add(key)
                found.append((p, name))
    return found


def install_extension(profiles, xpi_bytes):
    installed = []
    for p, _ in profiles:
        ext = p / "extensions"
        ext.mkdir(parents=True, exist_ok=True)
        target = ext / (ADDON_ID + ".xpi")
        tmp = target.with_name(target.name + ".tmp")
        tmp.write_bytes(xpi_bytes)
        os.replace(tmp, target)
        # XPI 里有本机 relay token；即使不含密码，也不该让同机其他用户读。
        os.chmod(target, 0o600)
        installed.append(target)
    return installed


PRIV_PREFS = (
    ("extensions.experiments.enabled", "true"),
    ("xpinstall.signatures.required", "false"),
)


def _priv_xpi_bytes(xpi_file=""):
    # 特权构建默认用源码目录里的 dist-priv（node tools/build.mjs --privileged 的产物）。
    if xpi_file:
        src = Path(xpi_file)
    else:
        src = Path(__file__).resolve().parents[2] / "dist-priv"
        if not src.is_dir():
            src = Path.cwd() / "dist-priv"
    if src.is_dir():
        if not (src / "manifest.json").is_file():
            raise DeployError("这个目录不是扩展包（没有 manifest.json）：" + str(src))
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for f in sorted(src.rglob("*")):
                if f.is_file():
                    z.write(f, str(f.relative_to(src)))
        return buf.getvalue(), str(src)
    if src.is_file():
        return src.read_bytes(), str(src)
    raise DeployError("没找到特权扩展包：" + str(src) + "\n"
                      "先在源码目录跑 node tools/build.mjs --privileged 生成 dist-priv，再用 --xpi-file 指明")


def _pref_value(text, key):
    # 读 user.js / prefs.js 里该 pref 的最后一次赋值；没写过返回 None。
    val = None
    for m in re.finditer(r'user_pref\(\s*"([^"]+)"\s*,\s*(true|false|\d+)\s*\)', text):
        if m.group(1) == key:
            val = m.group(2)
    return val


def ensure_priv_prefs(profile):
    # 只往 user.js 追加，不动用户已有内容；值相同就不重复写，值不同就追加一行覆盖（user.js 后者生效）。
    user_js = profile / "user.js"
    text = user_js.read_text(encoding="utf-8") if user_js.is_file() else ""
    added = []
    for key, want in PRIV_PREFS:
        if _pref_value(text, key) == want:
            continue
        added.append(key)
    if added:
        sep = "" if (not text or text.endswith("\n")) else "\n"
        block = "\n// Xeno 特权层（可信事件 isTrusted）；只在开发者版 / Nightly / ESR / 无品牌构建生效\n"
        block += "".join('user_pref("%s", %s);\n' % (k, dict(PRIV_PREFS)[k]) for k in added)
        with user_js.open("a", encoding="utf-8") as f:
            f.write(sep + block)
        try:
            os.chmod(user_js, 0o600)
        except OSError:
            pass
    return {"file": str(user_js), "added": added}


def pick_port(home):
    cfg = cfgmod.load(Path(home) / ".local" / "share" / "miyu" / "relay.json")
    for port in (cfg.port, 49380, 49381, 49382, 49383, 49384):
        probe = socket.socket()
        try:
            probe.bind(("127.0.0.1", port))
            return port
        except OSError:
            continue
        finally:
            probe.close()
    raise DeployError("49380–49384 都被占用，先腾一个端口再装")


def write_launcher(layout):
    # 终端 AI「Miyu」(miyu-agent/miyu) 也占用 miyu 这个命令名。
    # 侧栏的终端命令改用 miyu-sidebar，绝不覆盖用户的终端 Miyu。
    script = layout.bin_dir / "miyu-sidebar"
    old = layout.bin_dir / "miyu"
    try:
        head = old.read_text(encoding="utf-8", errors="replace")[:600] if old.is_file() else ""
        if "from miyu.cli import main" in head and ".local/share/miyu/runtime" in head:
            # 旧启动器先留备份，再删；不能因为迁移把用户手写脚本直接抹掉。
            old.replace(old.with_name(old.name + ".bak"))
    except OSError:
        pass
    runtime = str(layout.runtime_dir)
    body = (
        "#!/usr/bin/env python3\n"
        "import os, sys\n"
        "sys.path.insert(0, " + repr(runtime) + ")\n"
        "os.environ.setdefault('MIYU_HOME', " + repr(str(layout.home)) + ")\n"
        "from miyu.cli import main\n"
        "raise SystemExit(main())\n"
    )
    layout.bin_dir.mkdir(parents=True, exist_ok=True)
    script.write_text(body, encoding="utf-8")
    os.chmod(script, 0o755)
    return script


def write_relay(layout, port, token=None):
    conf = cfgmod.ensure_token(layout.config_file, port)
    return conf


def agents_block(home):
    launcher = str(Path(home) / ".local" / "bin" / "miyu-sidebar")
    return AGENTS_BLOCK.strip().replace("miyu-sidebar", '"' + launcher + '"')


def _upsert_agents_block(text, block):
    """Replace our section in place; never duplicate and never leave an old command block.

    Earlier installers skipped whenever MARKER existed, so an AGENTS.md written by an
    older Miyu kept calling `miyu` after the launcher had moved to `miyu-sidebar`.
    """
    start = text.find(MARKER)
    if start < 0:
        return None
    nxt = text.find("\n## ", start + len(MARKER))
    tail = text[nxt:] if nxt >= 0 else ""
    head = text[:start].rstrip()
    merged = (head + "\n\n" if head else "") + block
    merged += "\n\n" + tail[1:] if tail.startswith("\n") else "\n\n" + tail
    return merged.rstrip() + "\n"


def append_agents(home):
    target = Path(home) / ".config" / "opencode" / "AGENTS.md"
    block = agents_block(home)
    target.parent.mkdir(parents=True, exist_ok=True)
    old = ""
    if target.is_file():
        old = target.read_text(encoding="utf-8", errors="replace")
        merged = _upsert_agents_block(old, block)
        if merged is not None:
            if merged == old:
                return target, False, False
            shutil.copyfile(str(target), str(target) + ".bak")
            target.write_text(merged, encoding="utf-8")
            return target, False, True
        shutil.copyfile(str(target), str(target) + ".bak")
    with open(target, "a", encoding="utf-8") as f:
        body = (block if old else block.lstrip("\n")) + "\n"
        f.write(("\n" if old and not old.endswith("\n") else "") + body)
    return target, True, True


def _cmdline(pid):
    try:
        raw = open("/proc/%d/cmdline" % int(pid), "rb").read()
    except (OSError, ValueError):
        return ""
    return raw.replace(b"\x00", b" ").decode("utf-8", "replace")


def _pid_env(pid):
    try:
        raw = open("/proc/%d/environ" % int(pid), "rb").read()
    except (OSError, ValueError):
        return ""
    return raw.replace(b"\x00", b"\n").decode("utf-8", "replace")


def _stop_stale(layout):
    """8.x 的 miyu-bridge.py 可能还占着端口；换 9.x 前先让它退场。"""
    pid = 0
    try:
        pid = int(layout.pid_file.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        pid = 0
    victims = set()
    if pid:
        # pid 文件可能被旧进程/别的进程复用；不能只凭一个数字就 SIGTERM。
        line = _cmdline(pid)
        if "miyu.server" in line or "miyu-bridge.py" in line:
            victims.add(pid)
    try:
        out = subprocess.run(["ps", "-eo", "pid=,args="], capture_output=True, text=True, timeout=5).stdout
        for line in out.splitlines():
            parts = line.strip().split(None, 1)
            if len(parts) != 2:
                continue
            p, args = parts
            if "miyu-bridge.py" in args or "miyu.server" in args:
                # 命令行走 launcher 时 MIYU_HOME 在环境里，不在 argv；只看 argv
                # 会漏掉真正占用端口的旧 server。
                if str(layout.data_dir) in args or str(layout.data_dir) in _pid_env(int(p)):
                    victims.add(int(p))
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    for p in victims:
        try:
            os.kill(p, signal.SIGTERM)
        except OSError:
            pass
    if victims:
        time.sleep(0.3)


def firefox_running():
    try:
        out = subprocess.run(["ps", "-eo", "args="], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    hits = []
    for line in out.splitlines():
        args = line.strip()
        if not args:
            continue
        head = args.split(None, 1)[0]
        base = os.path.basename(head)
        if base in ("firefox", "firefox-bin", "firefox-developer-edition", "firefox-esr") or "org.mozilla.firefox" in args:
            hits.append(args[:120])
    return hits


def install(home=None, xpi_url="", xpi_sha="", xpi_file="", port=0, force=False, privileged=False):
    layout = Layout(home)
    layout.ensure()
    running = firefox_running()
    if running and not force:
        raise DeployError(
            "Firefox 还开着。它运行时会锁住扩展清单，这时换 xpi 会被判成“已禁用”。\n"
            "先把 Firefox 完全退出（连后台窗口一起），再跑一次；确认退干净可以看 pgrep -a firefox。\n"
            "确实想带着浏览器装，就加 --force，然后重启 Firefox。"
        )
    _stop_stale(layout)
    raw = None
    if privileged:
        raw, _src = _priv_xpi_bytes(xpi_file)
    elif not xpi_file:
        if not xpi_url:
            raise DeployError("既没有 --xpi-url 也没有 --xpi-file")
        xpi_file = download(xpi_url, layout.data_dir / "miyu.xpi", xpi_sha)
    else:
        xpi_file = Path(xpi_file)

    chosen = int(port) if port else pick_port(layout.home)
    conf = write_relay(layout, chosen, None)

    seed = {
        "ok": True,
        "endpoint": "https://open.bigmodel.cn/api/paas/v4",
        "ocBase": "http://127.0.0.1:49374",
        "relayToken": conf.token,
        "relayPort": conf.port,
    }
    xpi_bytes = rewrite_xpi(raw if raw is not None else xpi_file.read_bytes(), seed)
    profiles = discover_profiles(layout.home)
    if not profiles:
        raise DeployError("一个 Firefox 配置都没找到：先启动一次 Firefox，再跑这个")
    targets = install_extension(profiles, xpi_bytes)
    prefs = [ensure_priv_prefs(p) for p, _ in profiles] if privileged else []
    script = write_launcher(layout)
    agents_file, appended, updated = append_agents(layout.home)
    return {
        "port": conf.port,
        "token": conf.token,
        "profiles": [str(p) for p, _ in profiles],
        "xpi": [str(t) for t in targets],
        "launcher": str(script),
        "agents": str(agents_file),
        "agents_appended": appended,
        "agents_updated": updated,
        "oc_key": False,
        "bytes": len(xpi_bytes),
        "privileged": privileged,
        "prefs": prefs,
    }


def summary(res):
    lines = [
        "装好了：",
        "  · Firefox 配置 " + str(len(res["profiles"])) + " 个：" + "、".join(Path(p).name for p in res["profiles"]),
        "  · 扩展写入 " + str(len(res["xpi"])) + " 份（" + str(res["bytes"]) + " 字节）",
        "  · 中转端口 127.0.0.1:" + str(res["port"]) + "（token 已写进 relay.json，0600）",
        "  · 命令 " + res["launcher"],
        "  · AGENTS.md " + ("已追加" if res["agents_appended"] else "已更新" if res.get("agents_updated") else "已是最新，未改动") + " · " + res["agents"],
        "  · 本机密码不会写进扩展，去侧栏「钥匙」里手动填一次",
    ]
    if res.get("privileged"):
        lines += [
            "",
            "特权版（isTrusted 可信事件）：",
            "  · 这是本地装的实验扩展，不能上 AMO 分发。",
            "  · 只在开发者版 / Nightly / ESR / 无品牌构建生效；正式版和 Beta 编译期就关掉了实验 API。",
        ]
        for pr in res.get("prefs", []):
            got = ("追加了 " + "、".join(pr["added"])) if pr["added"] else "两条开关都已就位"
            lines.append("  · user.js " + got + " · " + pr["file"])
        lines.append("  · xpinstall.signatures.required=false 是整份配置的全局开关：只给这台机器用，不要写进交付包。")
        lines.append("  · 重启 Firefox 后，侧栏回执里出现「可信事件」才算生效；仍是「合成（…）」说明这份 Firefox 没加载特权层。")
    return "\n".join(lines)
