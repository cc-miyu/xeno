#!/usr/bin/env python3
"""Deterministic XPI / runtime / source archive writer.

zopfli is optional: when present it produces a smaller ZIP/gzip, when absent
the standard library is used so packaging still works on a clean machine.
"""
import gzip
import io
import os
import sys
import tarfile
import zipfile

try:
    import zopfli.gzip as _zgzip
    import zopfli.zopfli as _zraw
except Exception:  # pragma: no cover - fallback for minimal builders
    _zgzip = None
    _zraw = None


class _ZopfliDeflate:
    """zipfile compressor shim: buffer the entry, emit one raw DEFLATE stream."""
    def __init__(self):
        self.buf = bytearray()

    def compress(self, data):
        self.buf.extend(data)
        return b""

    def flush(self):
        data = _zraw.compress(bytes(self.buf), verbose=0, numiterations=15, blocksplitting=1)
        # zopfli returns a zlib wrapper: 2-byte header + raw deflate + 4-byte adler.
        return data[2:-4]


def xpi(root, out):
    original = zipfile._get_compressor
    if _zraw is not None:
        # CPython 3.9/3.10 调 _get_compressor(compress_type) 只传一个参数，
        # 3.11+ 才传 (compress_type, compresslevel)。*a 同时接住两种签名，
        # 否则 pyproject 声明的 >=3.9 在 3.10 机器上 npm run package 直接 TypeError。
        zipfile._get_compressor = lambda *a: (
            _ZopfliDeflate() if a and a[0] == zipfile.ZIP_DEFLATED else original(*a)
        )
    try:
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            for base, dirs, names in os.walk(root):
                dirs.sort()
                for n in sorted(names):
                    p = os.path.join(base, n)
                    rel = os.path.relpath(p, root)
                    info = zipfile.ZipInfo(rel, date_time=(1980, 1, 1, 0, 0, 0))
                    info.compress_type = zipfile.ZIP_DEFLATED
                    info.external_attr = 0o100644 << 16
                    with open(p, "rb") as fh:
                        z.writestr(info, fh.read())
    finally:
        zipfile._get_compressor = original


def runtime(root, out):
    buf = io.BytesIO()
    def norm(ti):
        if "__pycache__" in ti.name:
            return None
        ti.mtime = 0
        ti.uid = 0
        ti.gid = 0
        ti.uname = ""
        ti.gname = ""
        ti.mode = 0o755 if ti.isdir() else 0o644
        return ti
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name in ("miyu", "pyproject.toml", "install-template.py"):
            t.add(os.path.join(root, "python", name), arcname=name, filter=norm)
        contracts = os.path.join(root, "contracts")
        for f in sorted(os.listdir(contracts)):
            if f.endswith(".json"):
                t.add(os.path.join(contracts, f), arcname="contracts/" + f, filter=norm)
    data = buf.getvalue()
    if _zgzip is not None:
        with open(out, "wb") as fh:
            fh.write(_zgzip.compress(data, numiterations=15, blocksplitting=1))
    else:
        with gzip.GzipFile(filename=out, mode="wb", mtime=0) as gz:
            gz.write(data)


def source(root, out):
    """Package only the current source tree.

    `history/`, `dist/`, `node_modules/`, old release docs, old perf snapshots
    and caches never enter this archive. This is the boundary that keeps a
    release source tarball from turning into a museum of previous versions.
    """
    import json
    pkg = json.load(open(os.path.join(root, "package.json"), encoding="utf-8"))
    version = pkg["version"]
    prefix = "miyu-" + version + "/"
    dirs = ["src", "extension", "tools", "qa", "contracts", "python",
            "bench", "lab", "prototype", "docs", "perf", ".github"]
    files = ["README.md", "ARCHITECTURE.md", "MICROKERNEL.md", "QUALITY.md",
             "BENCHMARKS.md", "SECURITY.md", "PRECONDITIONS.md", ".gitignore",
             "package.json", "package-lock.json", ".gate-baseline.json"]
    for name in ("RELEASE-" + version + ".md", "EVIDENCE-" + version + ".md"):
        p = os.path.join(root, name)
        if not os.path.isfile(p):
            raise SystemExit("source archive missing " + name)
        files.append(name)
    for required in ("qa/check.mjs", "qa/test-net.mjs", ".gate-baseline.json"):
        if not os.path.isfile(os.path.join(root, required)):
            raise SystemExit("source archive missing " + required)

    def norm(ti):
        if "__pycache__" in ti.name or ti.name.endswith(".pyc"):
            return None
        ti.mtime = 0
        ti.uid = 0
        ti.gid = 0
        ti.uname = ""
        ti.gname = ""
        ti.mode = 0o755 if ti.isdir() else 0o644
        return ti

    added = set()

    def add_path(t, path, arcname):
        if os.path.isdir(path):
            for base, subdirs, names in os.walk(path):
                subdirs[:] = sorted(d for d in subdirs if d not in ("__pycache__", "node_modules"))
                rel = os.path.relpath(base, root)
                arc = prefix + rel
                if arc not in added:
                    added.add(arc)
                    t.add(base, arcname=arc, filter=norm, recursive=False)
                for n in sorted(names):
                    if n.endswith(".pyc") or n == ".DS_Store":
                        continue
                    if os.path.islink(os.path.join(base, n)):
                        continue
                    p = os.path.join(base, n)
                    relp = os.path.relpath(p, root)
                    arcp = prefix + relp
                    if arcp in added:
                        continue
                    added.add(arcp)
                    t.add(p, arcname=arcp, filter=norm, recursive=False)
        else:
            arc = prefix + arcname
            if arc in added:
                return
            added.add(arc)
            t.add(path, arcname=arc, filter=norm, recursive=False)

    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name in dirs:
            p = os.path.join(root, name)
            if not os.path.isdir(p):
                continue
            if name == "perf":
                for n in sorted(os.listdir(p)):
                    if n.endswith(".mjs") or n in (
                        "baseline-" + version + ".json",
                        "code-budget-" + version + ".json",
                        "contracts-" + version + ".json",
                        "mutate-" + version + ".json",
                    ):
                        add_path(t, os.path.join(p, n), "perf/" + n)
            else:
                add_path(t, p, name)
        for name in files:
            p = os.path.join(root, name)
            if os.path.isfile(p):
                add_path(t, p, name)
    data = buf.getvalue()
    with open(out, "wb") as fh:
        fh.write(gzip.compress(data, mtime=0))


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("xpi", "runtime", "source"):
        raise SystemExit("usage: archive.py xpi|runtime|source ROOT OUT")
    if sys.argv[1] == "xpi":
        xpi(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "runtime":
        runtime(sys.argv[2], sys.argv[3])
    else:
        source(sys.argv[2], sys.argv[3])


if __name__ == "__main__":
    main()
