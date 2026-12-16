from __future__ import annotations

import subprocess
import time
from pathlib import Path

from .common import slug, shell_join, truncate
from .paths import ROOT


class Check:
    def __init__(self, name: str, status: str, detail: str = "", seconds: float = 0.0,
                 command: str = "", log: str = "", required: bool = True, data=None):
        self.name = name
        self.status = status
        self.detail = detail
        self.seconds = seconds
        self.command = command
        self.log = log
        self.required = required
        self.data = data

    def as_dict(self) -> dict:
        return {
            "name": self.name,
            "status": self.status,
            "required": self.required,
            "seconds": round(self.seconds, 3),
            "command": self.command,
            "log": self.log,
            "detail": self.detail,
            "data": self.data,
        }


class Runner:
    def __init__(self, out_dir: Path):
        self.out_dir = out_dir
        self.log_dir = out_dir / "logs"
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self.checks: list[Check] = []
        self.build_ok = None
        self.started = time.time()

    def add(self, name: str, status: str, detail: str = "", seconds: float = 0.0,
            command: str = "", log: str = "", required: bool = True, data=None) -> Check:
        c = Check(name, status, detail, seconds, command, log, required, data)
        self.checks.append(c)
        print("[%-6s] %-42s %s" % (status, name, detail))
        return c

    def run(self, name: str, cmd: list[str], timeout: int = 300,
            required: bool = True, capture: bool = False, cwd: Path = ROOT,
            env: dict | None = None) -> Check:
        started = time.monotonic()
        log_path = self.log_dir / (slug(name) + ".log")
        command = shell_join(cmd)
        print("       $ %s" % command)
        try:
            if capture:
                p = subprocess.run(
                    [str(x) for x in cmd], cwd=str(cwd), text=True, capture_output=True,
                    timeout=timeout, env=env, start_new_session=True,
                )
                output = ((p.stdout or "") + "\n" + (p.stderr or "")).strip()
                log_path.write_text(output + "\n", encoding="utf-8")
                rc = p.returncode
            else:
                with log_path.open("w", encoding="utf-8") as log:
                    log.write("$ " + command + "\n\n")
                    log.flush()
                    p = subprocess.run(
                        [str(x) for x in cmd], cwd=str(cwd), stdout=log, stderr=subprocess.STDOUT,
                        timeout=timeout, text=True, env=env, start_new_session=True,
                    )
                output = log_path.read_text(encoding="utf-8", errors="replace")
                rc = p.returncode
        except subprocess.TimeoutExpired:
            rc = 124
            output = "timeout after %ss\n$ %s" % (timeout, command)
            log_path.write_text(output + "\n", encoding="utf-8")
        except FileNotFoundError as e:
            rc = 127
            output = str(e)
            log_path.write_text(output + "\n", encoding="utf-8")
        except Exception as e:
            rc = 125
            output = str(e)
            log_path.write_text(output + "\n", encoding="utf-8")
        seconds = time.monotonic() - started
        tail = "\n".join(output.strip().splitlines()[-8:])
        status = "PASS" if rc == 0 else "FAIL"
        detail = "exit=%s  %s" % (rc, truncate(tail, 240))
        return self.add(name, status, detail, seconds, command, str(log_path), required,
                        {"exit": rc, "tail": tail})

    def summary(self) -> dict:
        fail = [c for c in self.checks if c.status == "FAIL"]
        skip = [c for c in self.checks if c.status == "SKIP" and c.required]
        optional_skip = [c for c in self.checks if c.status == "SKIP" and not c.required]
        if fail:
            verdict = "FAIL"
        elif skip:
            verdict = "PARTIAL"
        else:
            verdict = "PASS"
        return {
            "verdict": verdict,
            "failed": len(fail),
            "required_skipped": len(skip),
            "optional_skipped": len(optional_skip),
            "seconds": round(time.time() - self.started, 1),
        }
