"""本地 OCR：把截图转成文字，让任何文本模型都能读屏。

只依赖系统里的 tesseract，不把大模型权重塞进扩展包。
没装 tesseract 时返回明确的 E_NO_OCR，不让上层误以为页面有正文。
"""
import base64
import hashlib
import os
import shutil
import subprocess
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from threading import Event, Lock, Semaphore

MAX_IMAGE = 16 * 1024 * 1024
MAX_TEXT = 8000
DEFAULT_LANG = "chi_sim+eng"
CACHE_MAX = 8

# 相同截图重复识屏时（例如用户连点两次）直接命中缓存；语言列表也只跑一次
# `tesseract --list-langs`，不把同一份系统查询每张图重做一遍。
_cache = OrderedDict()
_cache_lock = Lock()
# 同图并发请求只让一个线程真正跑 tesseract，其余等它的结果。
# 这比“每个请求各起一个 OCR 子进程”稳，4GB 机器不会同时压两份模型。
_inflight = {}
_inflight_lock = Lock()


class OcrError(RuntimeError):
    def __init__(self, code, message):
        self.code = str(code)
        self.message = str(message)
        super().__init__(self.message)


def available():
    return bool(shutil.which("tesseract"))


def _ensure():
    if not available():
        raise OcrError(
            "E_NO_OCR",
            "本机没装 tesseract。Arch 上先跑：sudo pacman -S tesseract tesseract-data-chi_sim tesseract-data-eng",
        )


_LANG = {"at": 0.0, "rows": None}


def languages():
    # 30 秒过期：用户装完 tesseract-data-chi_sim 不重启 relay 也能用上，
    # 而不是一直拿旧列表回落到 eng、装了中文包还是乱码。
    # 单调钟：系统时间回拨也不会让缓存永不过期。
    now = time.monotonic()
    hit = _LANG["rows"]
    if hit is not None and now - _LANG["at"] < 30:
        return hit
    if not available():
        return []
    try:
        out = subprocess.run(
            ["tesseract", "--list-langs"], capture_output=True, text=True, timeout=8
        )
    except (OSError, subprocess.SubprocessError):
        return []
    rows = (out.stdout or out.stderr or "").splitlines()
    got = [x.strip() for x in rows if x.strip() and "List of available" not in x]
    _LANG["rows"] = got
    _LANG["at"] = now
    return got


def pick_lang(want=""):
    got = languages()
    asked = [x.strip() for x in str(want or "").split("+") if x.strip()]
    keep = [x for x in asked if x in got]
    if keep:
        return "+".join(keep)
    if "chi_sim" in got:
        return "chi_sim+eng" if "eng" in got else "chi_sim"
    if "eng" in got:
        return "eng"
    return got[0] if got else DEFAULT_LANG


def decode(data):
    raw = str(data or "").strip()
    if "," in raw and raw.lower().startswith("data:"):
        raw = raw.split(",", 1)[1]
    try:
        blob = base64.b64decode(raw, validate=True)
    except Exception as e:
        raise OcrError("E_BAD_IMAGE", "截图不是有效的图片数据：" + str(e)[:80])
    if not blob:
        raise OcrError("E_BAD_IMAGE", "截图是空的")
    if len(blob) > MAX_IMAGE:
        raise OcrError("E_TOO_BIG", "截图超过 16MB，先缩小窗口再试")
    return blob


def _key(blob, lang):
    return hashlib.sha256(blob).hexdigest() + ":" + lang


def _cache_get(key):
    with _cache_lock:
        hit = _cache.get(key)
        if hit is None:
            return None
        _cache.move_to_end(key)
        return dict(hit)


def _cache_put(key, item):
    with _cache_lock:
        _cache[key] = item
        _cache.move_to_end(key)
        while len(_cache) > CACHE_MAX:
            _cache.popitem(last=False)


def clear_cache():
    with _cache_lock:
        _cache.clear()


def _run(blob, chosen):
    # 直接走 stdin，不落临时文件；截图在内存里读一次就交给 tesseract。
    # --dpi 150 让 tesseract 跳过无分辨率图片的分辨率探测。
    proc = subprocess.run(
        ["tesseract", "-", "stdout", "-l", chosen, "--psm", "3", "--dpi", "150"],
        input=blob, capture_output=True, timeout=12,
    )
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout or "tesseract 失败".encode("utf-8")).decode("utf-8", "replace").strip()
        raise OcrError("E_OCR_FAIL", "OCR 失败：" + msg[:160])
    text = "\n".join(
        line.rstrip() for line in (proc.stdout or b"").decode("utf-8", "replace").splitlines()
    ).strip()
    return text[:MAX_TEXT]


# tesseract 是独立进程，但 server 默认 4 个请求线程、每请求还能再开 2~4 路，
# 两个 /ocr 并发就能把 2 核机器塞满 8 个进程。全局只放“核数”个槽。
_cap_lock = Lock()
_cap = None


def _cores():
    # cgroup 限核容器里 cpu_count 报的是宿主核数，先读配额。
    try:
        with open("/sys/fs/cgroup/cpu.max", "r") as f:
            parts = f.read().split()
        quota, period = parts[0], parts[1] if len(parts) > 1 else "100000"
        if quota != "max":
            return max(1, min(int(float(quota) / float(period)), os.cpu_count() or 1))
    except (OSError, ValueError, IndexError):
        pass
    return max(1, os.cpu_count() or 2)


def _slots():
    global _cap
    with _cap_lock:
        if _cap is None:
            _cap = Semaphore(_cores())
        return _cap


def _ocr(blob, chosen):
    try:
        with _slots():
            return _run(blob, chosen)
    except subprocess.TimeoutExpired:
        raise OcrError("E_OCR_TIMEOUT", "OCR 超过 12 秒；这一页图太大或字太密")
    except (OSError, subprocess.SubprocessError) as e:
        raise OcrError("E_OCR_FAIL", "启动 tesseract 失败：" + str(e)[:120])


def _scan(blob, chosen):
    key = _key(blob, chosen)
    hit = _cache_get(key)
    if hit is not None:
        return hit
    with _inflight_lock:
        wait = _inflight.get(key)
        owner = wait is None
        if owner:
            wait = Event()
            _inflight[key] = wait
    if not owner:
        if not wait.wait(35):
            raise OcrError("E_OCR_TIMEOUT", "同一张截图的 OCR 还没跑完（可能字太密），稍后再试")
        hit = _cache_get(key)
        if hit is not None:
            return hit
        # owner 已经失败；同一波 waiter 不要各自再起一次 tesseract。
        raise OcrError("E_OCR_FAIL", "同一张截图的 OCR 刚刚失败，稍后再试")
    try:
        text = _ocr(blob, chosen)
        item = {"text": text, "lang": chosen, "chars": len(text)}
        _cache_put(key, item)
        return dict(item)
    finally:
        with _inflight_lock:
            _inflight.pop(key, None)
        wait.set()


def recognize(data, lang=""):
    _ensure()
    blob = decode(data)
    chosen = pick_lang(lang)
    return _scan(blob, chosen)


def recognize_many(images, lang=""):
    """一张请求里处理多张截图：语言只挑一次、相同图只跑一次。

    返回顺序与入参一致；重复图直接复用同一份结果，避免队列里同一张图跑两遍。
    """
    if not isinstance(images, list) or not images:
        raise OcrError("E_BAD_IMAGE", "没有收到截图")
    if len(images) > 64:
        raise OcrError("E_BAD_IMAGE", "一次最多识别 64 张截图")
    _ensure()
    chosen = pick_lang(lang)
    # 先去重再并发：64 张串行最坏 768 秒，而 tesseract 是独立进程、互不干扰。
    # 同 key 的重复图只排一次 _scan，结果按入参顺序展开。
    jobs = {}
    order = []
    for data in images:
        blob = decode(data)
        key = _key(blob, chosen)
        order.append(key)
        jobs.setdefault(key, blob)
    keys = list(jobs)
    got = {}
    if len(keys) == 1:
        got[keys[0]] = _scan(jobs[keys[0]], chosen)
    else:
        # 并发度跟核数走：4 核以上给满 4，2 核只给 2。tesseract 自己还带 OpenMP 线程，
        # 在 2 核机器上 4 路并发实测只有 1.25× 提速，峰值内存却从 71MB 抬到 285MB。
        workers = min(4, len(keys), _cores())
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futs = [(k, pool.submit(_scan, jobs[k], chosen)) for k in keys]
            for k, fut in futs:
                got[k] = fut.result()
    return {"results": [dict(got[k]) for k in order], "lang": chosen}
