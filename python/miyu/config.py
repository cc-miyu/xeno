import json
import os
import secrets
import tempfile
from pathlib import Path

DEFAULT_PORT = 49380


class RelayConfig:
    def __init__(self, port=DEFAULT_PORT, token=""):
        self.port = int(port or DEFAULT_PORT)
        self.token = str(token or "")

    def as_dict(self):
        return {"port": self.port, "token": self.token}


def load(path):
    p = Path(path)
    try:
        raw = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        raw = {}
    if not isinstance(raw, dict):
        raw = {}
    return RelayConfig(raw.get("port") or DEFAULT_PORT, raw.get("token") or "")


def save(path, cfg):
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(cfg.as_dict(), ensure_ascii=False, indent=2)
    fd, tmp = tempfile.mkstemp(prefix="relay.", dir=str(p.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(payload + "\n")
        os.chmod(tmp, 0o600)
        os.replace(tmp, p)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    return cfg


def ensure_token(path, port=DEFAULT_PORT):
    cfg = load(path)
    changed = False
    if not cfg.token:
        cfg.token = secrets.token_hex(32)
        changed = True
    if port and cfg.port != int(port):
        cfg.port = int(port)
        changed = True
    if changed:
        save(path, cfg)
    return cfg
