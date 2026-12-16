from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .browser import run_browser_probe
from .checks import add_machine_check, run_gpu_probe, run_host_bench
from .common import read_json, which
from .deps import ensure_deps, run_suites
from .machine import collect_machine
from .paths import ROOT
from .report import write_report
from .runner import Runner

VERSION = "unknown"





def main() -> int:
    ap = argparse.ArgumentParser(description="Miyu R5-A 本机硬件/真机验收")
    ap.add_argument("--quick", action="store_true", help="快速模式（行为回归仍走当前 QA 套件）")
    ap.add_argument("--no-build", action="store_true", help="跳过 npm run build，直接用现有 dist")
    ap.add_argument("--no-browser", action="store_true", help="跳过真实 Firefox 探测")
    ap.add_argument("--headed", action="store_true", help="Firefox 不用 headless；要看 HD610 真实合成时加这个")
    ap.add_argument("--require-browser", action="store_true", help="没有 Firefox/web-ext 时判 FAIL")
    ap.add_argument("--install-deps", action="store_true", help="缺 node_modules 时自动 npm ci")
    ap.add_argument("--with-mutation", action="store_true", help="兼容旧参数；旧变异脚本已移除，仅记录 SKIP")
    ap.add_argument("--gpu-bench", action="store_true", help="额外跑 6 秒 glxgears 粗测")
    ap.add_argument("--firefox", default=None, help="Firefox 可执行文件路径")
    ap.add_argument("--web-ext", default=None, help="web-ext 可执行文件路径")
    ap.add_argument("--no-npx", action="store_true", help="缺 web-ext 时不要用 npx 临时下载")
    ap.add_argument("--probe-timeout", type=int, default=180, help="等真实 Firefox probe 回执的秒数（低配机默认放宽到 180）")
    ap.add_argument("--out-dir", default=None, help="报告输出目录，默认 ./r5a-local")
    args = ap.parse_args()

    global VERSION
    pkg = read_json(ROOT / "package.json")
    VERSION = str(pkg.get("version") or "unknown")
    out_dir = Path(args.out_dir) if args.out_dir else Path.cwd() / "r5a-local"
    out_dir.mkdir(parents=True, exist_ok=True)
    r = Runner(out_dir)
    print("Miyu R5-A 本机验收 %s" % VERSION)
    print("仓库：%s" % ROOT)
    print("输出：%s\n" % out_dir)

    machine = collect_machine(args.firefox)
    add_machine_check(r, machine)
    if args.gpu_bench:
        run_gpu_probe(r, machine)

    deps_ok = ensure_deps(r, args)
    run_suites(r, args, deps_ok)
    if which("node") and (ROOT / "bench" / "host.bench.mjs").exists():
        run_host_bench(r)
    run_browser_probe(r, args, machine)

    json_path, md_path = write_report(r, machine, args, VERSION)
    s = r.summary()
    print("\n结论：%s（FAIL %d，必需 SKIP %d，可选 SKIP %d，%.1fs）" % (
        s["verdict"], s["failed"], s["required_skipped"], s["optional_skipped"], s["seconds"]))
    print("JSON：%s" % json_path)
    print("报告：%s" % md_path)
    if s["verdict"] == "FAIL":
        return 1
    if s["verdict"] == "PARTIAL":
        return 2
    return 0
