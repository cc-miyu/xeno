from __future__ import annotations

import json
import time
from pathlib import Path

from .common import truncate
from .runner import Runner





def write_report(r: Runner, machine: dict, args, version: str) -> tuple[Path, Path]:
    summary = r.summary()
    report = {
        "tool": "miyu-r5a-local",
        "version": version,
        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "machine": machine,
        "summary": summary,
        "checks": [c.as_dict() for c in r.checks],
        "coverage": [
            "本机硬件信息（CPU/RAM/GPU/Firefox/Node）",
            "本机 npm run build",
            "本机 JS 测试 / gates / contracts / Python（按参数）",
            "真实 Firefox + web-ext：扩展 origin 内 browser_fetch -> net.worker -> 本机 HTTP",
            "真实 Firefox：sidebar.html 作为扩展页在标签页加载",
        ],
        "not_covered": [
            "sidebar_action 真正侧栏的打开/关闭与 Alt+M 键盘路径（标签页打开 sidebar.html 不等于侧栏动作）",
            "完整 CORS 矩阵、relay 90 秒空闲重连",
            "CachyOS/fish 安装器与 Linux Python 安装器的端到端安装",
            "XPI 签名、不同 OpenCode 版本的兼容矩阵",
            "39/49 等旧版浏览器；本脚本只认 --firefox 指定的版本",
        ],
    }
    stamp = time.strftime("%Y%m%d-%H%M%S")
    json_path = r.out_dir / ("r5a-%s.json" % stamp)
    md_path = r.out_dir / ("r5a-%s.md" % stamp)
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    lines = [
        "# Miyu R5-A 本机验收",
        "",
        "- 结论：**%s**" % summary["verdict"],
        "- 版本：%s" % version,
        "- 机器：%s" % machine.get("os", "Linux"),
        "- CPU：%s" % (machine.get("cpu", {}).get("model") or machine.get("cpu", {}).get("Model name") or "?"),
        "- 内存：%s MiB（可用 %s MiB）" % (
            machine.get("memory_mib", {}).get("total", 0),
            machine.get("memory_mib", {}).get("available", 0)),
        "- GPU：%s" % (machine.get("gpu") or ["?"])[0],
        "- Firefox：%s" % (machine.get("firefox_version") or "?"),
        "- 生成时间：%s" % report["generated_at"],
        "",
        "## 检查",
        "",
        "| 检查 | 状态 | 耗时 | 说明 |",
        "|---|---|---:|---|",
    ]
    for c in r.checks:
        lines.append("| %s | %s | %.1fs | %s |" % (
            c.name.replace("|", "/"), c.status, c.seconds, truncate(c.detail, 180).replace("|", "/")))
    lines.extend([
        "",
        "## 未覆盖",
        "",
        *["- " + x for x in report["not_covered"]],
        "",
        "日志在 `%s`。" % r.log_dir,
        "",
    ])
    md_path.write_text("\n".join(lines), encoding="utf-8")
    return json_path, md_path
