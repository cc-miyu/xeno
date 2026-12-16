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
            r.run("QA 行为回归", [node, "tools/test.mjs"], timeout=1200)
        else:
            r.run("QA 行为回归", [node, "tools/test.mjs"], timeout=3600)
        r.run("静态门 gates", [*npm_cmd, "run", "gates"], timeout=300)
        r.run("契约 contracts", [node, "tools/contracts.mjs"], timeout=300)
        r.run("审计 audit", [node, "tools/audit.mjs"], timeout=120)
        if args.with_mutation:
            r.add("变异测试", "SKIP", "变异脚本已随旧自写测试移除，当前以工具/行为回归为准", required=False)
        if python:
            r.run("Python 编译检查", [python, "-m", "compileall", "-q", "python"], timeout=120)
        else:
            r.add("Python 编译检查", "FAIL", "没有 python3")
