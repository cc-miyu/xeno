from __future__ import annotations

import json
import re
import shlex
import shutil
import subprocess
from pathlib import Path

from .paths import ROOT, PROBE_LOG_LIMIT


def read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def truncate(text: str, limit: int = 300) -> str:
    text = " ".join(str(text or "").split())
    if len(text) <= limit:
        return text
    return text[: limit - 1] + "…"


def slug(text: str) -> str:
    text = re.sub(r"[^a-zA-Z0-9_.-]+", "-", text.strip()).strip("-")
    return text[:80] or "check"


def which(name: str) -> str | None:
    return shutil.which(name)


def find_firefox(hint: str | None = None) -> str | None:
    if hint:
        return hint
    for name in (
        "firefox",
        "firefox-esr",
        "firefox-bin",
        "firefox-developer-edition",
        "firefox-developer-edition-bin",
        "firefox-developer",
        "firefox-dev",
    ):
        found = which(name)
        if found:
            return found
    for candidate in (
        "/usr/lib/firefox/firefox",
        "/opt/firefox/firefox",
        "/usr/bin/firefox",
        "/usr/lib/firefox-developer-edition/firefox",
        "/opt/firefox-developer-edition/firefox",
        "/usr/lib/firefox-developer/firefox",
        "/opt/firefox-developer/firefox",
        "/usr/bin/firefox-developer-edition",
        "/usr/bin/firefox-developer-edition-bin",
    ):
        if Path(candidate).is_file():
            return candidate
    for base in (
        Path.home() / "firefox-developer-edition",
        Path.home() / "firefox",
        Path.home() / ".local" / "share" / "firefox-developer-edition",
    ):
        if (base / "firefox").is_file():
            return str(base / "firefox")
    return None


def npm_command(node_hint: str | None = None) -> list[str] | None:
    """返回能真正执行 npm 的参数。

    有些 CachyOS 用户用 mise/fnm/asdf，shell 里 npm 是函数或 shim，
    Python 的 shutil.which 看不到它；这时退回 node + npm-cli.js。
    返回 None 表示 node 和 npm 都不可用，调用方必须明确报错。
    """
    found = which("npm")
    if found:
        rc, _, _ = run_capture([found, "--version"], timeout=10)
        if rc == 0:
            return [found]

    node = node_hint or which("node")
    if not node:
        return None
    candidates: list[Path] = []
    node_path = Path(node)
    try:
        resolved = node_path.resolve()
    except Exception:
        resolved = node_path
    for base in (node_path.parent, resolved.parent):
        candidates.append(base / "npm")
        candidates.append(base.parent / "lib/node_modules/npm/bin/npm-cli.js")
    rc, out, _ = run_capture([
        node, "-e",
        "const p=require.resolve('npm/package.json');console.log(require('path').join(require('path').dirname(p),'bin','npm-cli.js'))",
    ], timeout=10)
    if rc == 0 and out.strip():
        candidates.append(Path(out.strip().splitlines()[-1]))
    for raw in (
        "/usr/lib/node_modules/npm/bin/npm-cli.js",
        "/usr/local/lib/node_modules/npm/bin/npm-cli.js",
        "/opt/nodejs/22/lib/node_modules/npm/bin/npm-cli.js",
    ):
        candidates.append(Path(raw))
    for pattern in (
        ".nvm/versions/node/*/lib/node_modules/npm/bin/npm-cli.js",
        ".asdf/installs/nodejs/*/lib/node_modules/npm/bin/npm-cli.js",
        ".local/share/mise/installs/node/*/lib/node_modules/npm/bin/npm-cli.js",
    ):
        candidates.extend(Path.home().glob(pattern))

    for candidate in candidates:
        if not candidate.is_file():
            continue
        if candidate.name == "npm-cli.js":
            rc, _, _ = run_capture([node, str(candidate), "--version"], timeout=10)
        else:
            rc, _, _ = run_capture([str(candidate), "--version"], timeout=10)
        if rc == 0:
            return [node, str(candidate)] if candidate.name == "npm-cli.js" else [str(candidate)]
    return None


def shell_join(cmd: list[str]) -> str:
    return " ".join(shlex.quote(str(x)) for x in cmd)


def run_capture(cmd: list[str], timeout: int = 15, cwd: Path = ROOT,
                env: dict | None = None) -> tuple[int, str, str]:
    try:
        p = subprocess.run(
            [str(x) for x in cmd], cwd=str(cwd), text=True, capture_output=True,
            timeout=timeout, env=env, start_new_session=True,
        )
        return p.returncode, p.stdout or "", p.stderr or ""
    except subprocess.TimeoutExpired:
        return 124, "", "timeout after %ss" % timeout
    except FileNotFoundError as e:
        return 127, "", str(e)
    except Exception as e:  # 不让采集阶段把整个验收脚本打断
        return 125, "", str(e)
