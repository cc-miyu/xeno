"""relay.host 盒子：本机中转是独立进程，不跟浏览器共进程。"""
from .. import server


class _Box:
    def __init__(self):
        self.api = {"status": self.status, "serve": self.serve}

    def status(self):
        return {"ok": True, "bind": "127.0.0.1"}

    def serve(self, argv=None):
        return server.main(argv)

    def handle(self, op, args):
        fn = self.api.get(op)
        if not fn:
            raise KeyError("relay.host 没有入口 " + str(op))
        return fn(*args) if isinstance(args, list) else fn(args)

    def snapshot(self):
        return {"bind": "127.0.0.1"}

    def restore(self, state):
        return None

    def health(self):
        return {"ok": True}

    def dispose(self):
        return None


def create(ctx=None):
    return _Box()
