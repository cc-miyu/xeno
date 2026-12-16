import os
from pathlib import Path


class Layout:
    def __init__(self, home=None):
        self.home = Path(home).expanduser() if home else Path(os.environ.get("MIYU_HOME") or Path.home())
        self.data_dir = self.home / ".local" / "share" / "miyu"
        self.bin_dir = self.home / ".local" / "bin"
        self.config_file = self.data_dir / "relay.json"
        self.pid_file = self.data_dir / "daemon.pid"
        self.runtime_dir = self.data_dir / "runtime"
        self.log_file = self.data_dir / "daemon.log"
        self.opencode_dir = self.home / ".config" / "opencode"

    def ensure(self):
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.bin_dir.mkdir(parents=True, exist_ok=True)
        return self

    def describe(self):
        return {
            "home": str(self.home),
            "data": str(self.data_dir),
            "bin": str(self.bin_dir),
            "config": str(self.config_file),
            "runtime": str(self.runtime_dir),
        }
