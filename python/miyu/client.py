import http.client
import json
import os
import socket
import signal
import subprocess
import sys
import time

from . import config as cfgmod


class DaemonDown(RuntimeError):
    pass


class _ConnError(OSError):
    """本机中转连接层失败；只有这种情况才值得重启/重连。"""

    def __init__(self, message, sent=False):
        super().__init__(message)
        self.sent = bool(sent)


_CONNS = {}


class _HTTP(http.client.HTTPConnection):
    def connect(self):
        super().connect()
        try:
            self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        except OSError:
            pass


class _Conn:
    """一条到本机中转的 keep-alive 连接。

    CLI 的 `run` 会把多条命令塞进同一个进程；旧版每条命令都新开
    urllib 连接，还要先 GET /status 探活，等于每条命令两次 TCP + 两次
    HTTP。这里按 (端口, token) 复用到同一条 HTTP/1.1 连接，连接坏了
    才丢掉重来。
    """

    __slots__ = ("port", "token", "conn")

    def __init__(self, port, token):
        self.port = int(port)
        self.token = str(token)
        self.conn = None

    def _open(self, timeout):
        self.conn = _HTTP("127.0.0.1", self.port, timeout=timeout)
        return self.conn

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except OSError:
                pass
            self.conn = None

    def request(self, path, payload, timeout, method="GET"):
        body = None
        headers = {"Accept": "application/json"}
        if payload is not None:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
        # token 放头里，不放 URL。
        headers["X-Miyu-Token"] = self.token
        target = path
        for attempt in (0, 1):
            sent = False
            try:
                if self.conn is None:
                    self._open(timeout)
                else:
                    # keep-alive 复用必须把新 timeout 写回 socket；否则
                    # status(timeout=1) 之后 call(timeout=25) 仍按 1 秒切断。
                    try:
                        self.conn.timeout = timeout
                        if self.conn.sock is not None:
                            self.conn.sock.settimeout(timeout)
                    except OSError:
                        self.close()
                        self._open(timeout)
                self.conn.request(method, target, body, headers)
                sent = True
                res = self.conn.getresponse()
                raw = res.read()
                if res.will_close:
                    self.close()
                if not raw:
                    return {}
                return json.loads(raw.decode("utf-8"))
            except (ConnectionError, http.client.HTTPException, OSError, ValueError) as e:
                self.close()
                # POST 已经发出去后不重试：/call 可能已经在侧栏执行完，
                # 连接半途断掉再发一次会把点击/写入做两遍。
                if attempt or sent:
                    raise _ConnError(str(e), sent)
        raise _ConnError("本机中转没有响应")


def _conf(layout):
    # 端口/token 只在安装/换端口时变。用 mtime 做缓存 key，进程内反复
    # 跑 run 不再每条命令读一次 relay.json；文件真变了会自动失效。
    path = str(layout.config_file)
    try:
        mtime = os.stat(path).st_mtime_ns
    except OSError:
        mtime = 0
    key = (path, mtime)
    hit = _CONF_CACHE.get(key)
    if hit is None:
        hit = cfgmod.load(path)
        if len(_CONF_CACHE) > 8:
            _CONF_CACHE.clear()
        _CONF_CACHE[key] = hit
    return hit


_CONF_CACHE = {}


def _conn(layout):
    conf = _conf(layout)
    key = (int(conf.port), str(conf.token))
    c = _CONNS.get(key)
    if c is None:
        if len(_CONNS) > 4:
            for old in _CONNS.values():
                old.close()
            _CONNS.clear()
        c = _Conn(*key)
        _CONNS[key] = c
    return c, conf


def _request(layout, path, payload=None, timeout=3):
    c, conf = _conn(layout)
    try:
        return c.request(path, payload, timeout, "POST" if payload is not None else "GET")
    except _ConnError as e:
        err = DaemonDown("中转无响应：" + str(e))
        err.sent = bool(getattr(e, "sent", False))
        raise err


def status(layout, timeout=1):
    try:
        data = _request(layout, "/status", timeout=timeout)
    except (DaemonDown, OSError, ValueError):
        return None
    # 端口可能被别的本地 JSON 服务占用。只认 Miyu 自己的状态包，
    # 不能把任意 200 + JSON 当成“守护进程已经启动”。
    if not isinstance(data, dict) or data.get("ok") is not True:
        return None
    if data.get("product") != "miyu" or not isinstance(data.get("attached"), bool):
        return None
    if not isinstance(data.get("pending"), int):
        return None
    return data


def daemon_pid(layout):
    try:
        return int(layout.pid_file.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return 0


def start(layout):
    if status(layout):
        return True
    layout.ensure()
    runtime = str(layout.runtime_dir)
    env = dict(os.environ)
    env["PYTHONPATH"] = runtime + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    log = open(layout.log_file, "ab")
    try:
        proc = subprocess.Popen(
            [sys.executable, "-m", "miyu.server", "--daemon"],
            stdout=log, stderr=log, stdin=subprocess.DEVNULL,
            env=env, start_new_session=True, close_fds=True,
        )
    finally:
        # 子进程已经 dup 了 stdout/stderr；父进程这端必须关，否则每次
        # daemon start 都漏一个 fd，run 模式下反复起停会把 fd 表吃满。
        log.close()
    try:
        layout.pid_file.write_text(str(proc.pid), encoding="utf-8")
    except OSError:
        pass
    for _ in range(20):
        time.sleep(0.1)
        if status(layout):
            return True
    return False


def _is_our_daemon(pid):
    """只杀确实是 miyu.server 的进程；pid 文件可能是旧的/别人的。"""
    try:
        raw = open("/proc/%d/cmdline" % int(pid), "rb").read()
    except OSError:
        return False
    return b"miyu.server" in raw


def stop(layout):
    pid = daemon_pid(layout)
    alive = status(layout) is not None
    if pid and _is_our_daemon(pid):
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
    for _ in range(20):
        if status(layout) is None:
            break
        time.sleep(0.1)
    try:
        layout.pid_file.unlink()
    except OSError:
        pass
    return not alive or status(layout) is None


def ensure(layout):
    if status(layout):
        return True
    if not start(layout):
        raise DaemonDown("中转没起来：看 " + str(layout.log_file))
    return True


def call(layout, cmd, body=None, timeout=25):
    # 先直接打 /call；只有连接层失败才探活/启动。旧版每条命令先 GET
    # /status 再 POST /call，本地两条命令就多一倍 RTT。
    payload = {"cmd": cmd}
    if body is not None:
        payload["body"] = body
    try:
        return _request(layout, "/call", payload, timeout=timeout)
    except DaemonDown as e:
        # 请求已经发出去过就不重放；只对“连不上/没发出”的情况启动守护进程再试。
        if getattr(e, "sent", False):
            raise
        ensure(layout)
        return _request(layout, "/call", payload, timeout=timeout)
