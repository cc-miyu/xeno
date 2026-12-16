from __future__ import annotations

from .common import npm_command, which
from .paths import ROOT


def ensure_deps(r: Runner, args) -> bool:
    if (ROOT / "node_modules").is_dir() and not args.install_deps:
        return True
    if args.install_deps:
        npm_cmd = npm_command()
        if not npm_cmd:
            r.add("依赖安装", "FAIL", "没有可执行的 npm；确认 node/npm 安装，再重试")
            return False
        c = r.run("依赖安装 npm ci", [*npm_cmd, "ci"], timeout=1200)
        return c.status == "PASS"
    r.add("依赖检查", "FAIL",
          "缺 node_modules；先在该仓库执行 npm ci，或重跑时加 --install-deps")
    return False


def run_suites(r: Runner, args, deps_ok: bool) -> None:
    node = which("node")
    npm_cmd = npm_command(node)
    python = which("python3")
    if not node or not npm_cmd:
        r.add("测试前置", "FAIL", "缺 node 或 npm")
        return
    if deps_ok:
        if not args.no_build:
            c = r.run("构建 dist", [*npm_cmd, "run", "build"], timeout=300)
            r.build_ok = c.status == "PASS"
        else:
            r.add("构建 dist", "SKIP", "按 --no-build 跳过；dist 可能不是当前源码", required=True)
        if args.quick:
            r.add("JS 全量测试", "SKIP", "--quick 只跑目标回归，不是全量验收", required=True)
            targets = [
                "tests/js/control.spec.mjs",
                "tests/js/sim.userflow.spec.mjs",
                "tests/js/ui.buttons.spec.mjs",
            ]
            r.run("JS 目标回归", [node, "--test", *targets], timeout=600)
        else:
            specs = [str(p.relative_to(ROOT)) for p in sorted((ROOT / "tests/js").glob("*.spec.mjs"))]
            # 4GB/Celeron 机器上 51 个 spec 并发会把测试子进程挤死；
            # 单并发换稳定，代价只是慢一点。
            r.run("JS 全量测试", [node, "--test", "--test-concurrency=1", *specs], timeout=3600)
        r.run("静态门 gates", [*npm_cmd, "run", "gates"], timeout=300)
        r.run("契约 contracts", [node, "tools/contracts.mjs"], timeout=120)
        if not args.quick:
            if args.with_mutation:
                r.run("变异测试 mutate", [node, "tools/mutate.mjs"], timeout=1800)
            else:
                r.add("变异测试 mutate", "SKIP", "默认不跑；需要时加 --with-mutation", required=False)
        if python:
            r.run("Python 单测", [python, "-m", "unittest", "discover", "-s", "tests/py", "-q"], timeout=600)
        else:
            r.add("Python 单测", "FAIL", "没有 python3")
