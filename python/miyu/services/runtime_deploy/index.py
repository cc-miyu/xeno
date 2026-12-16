"""runtime.deploy 盒子：装扩展、写配置、拉起中转。"""
from .. import deploy


class _Box:
    def __init__(self):
        self.api = {"install": deploy.install, "summary": deploy.summary}

    def handle(self, op, args):
        fn = self.api.get(op)
        if not fn:
            raise KeyError("runtime.deploy 没有入口 " + str(op))
        return fn(*args) if isinstance(args, list) else fn(args)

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
