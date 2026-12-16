"""runtime.cli 盒子：终端只认一行 miyu 命令。"""
from .. import cli


class _Box:
    def __init__(self):
        self.api = {"main": cli.main}

    def handle(self, op, args):
        if op != "main":
            raise KeyError("runtime.cli 没有入口 " + str(op))
        argv = args if isinstance(args, list) else ([] if args is None else [args])
        return cli.main(argv)

    def snapshot(self):
        return None

    def restore(self, state):
        return None

    def health(self):
        return {"ok": True}

    def dispose(self):
        return None


def create(ctx=None):
    return _Box()
