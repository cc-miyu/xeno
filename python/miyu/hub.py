"""18.0 中转内核：单事件循环里的有界队列 + Future。

所有命令和 SSE 都在同一个 event loop 里：命令用 Future 等待，SSE 用有界
asyncio.Queue，断线时一次性唤醒所有在途调用，不再为每个连接占一条线程。
"""

import asyncio
import secrets

MAX_PENDING = 1024


class AsyncHub:
    """本机中转的内存状态：一个扩展长连接、若干在途命令。"""

    __slots__ = ("_queue", "_client_id", "_pending", "_seq", "_loop")

    def __init__(self):
        self._queue = None          # asyncio.Queue | None
        self._client_id = ""
        self._pending = {}          # rid -> Future[(ok, text)]
        self._seq = 0
        self._loop = None

    def bind(self, loop):
        self._loop = loop

    def _get_loop(self):
        if self._loop is None:
            self._loop = asyncio.get_running_loop()
        return self._loop

    def attach(self):
        """换一条新 SSE 连接，旧连接收到 None 后退出。"""
        q = asyncio.Queue(maxsize=1024)
        cid = secrets.token_hex(4)
        old = self._queue
        self._queue = q
        self._client_id = cid
        # 旧连接上的在途命令已经不可能再由新连接回复，先让调用方拿到明确失败，
        # 不要拖到超时；旧队列即使满，也要腾出位置投递退出哨兵。
        pending, self._pending = self._pending, {}
        # 新连接可能还持有旧连接上的命令；先给这些 id 投 cancel，避免换线后
        # 旧点击在侧栏队列里继续执行。
        for rid in pending:
            try:
                q.put_nowait({"id": rid, "cancel": True})
            except asyncio.QueueFull:
                break
        for slot in pending.values():
            if not slot.done():
                slot.set_result((False, "侧栏换了连接"))
        if old is not None:
            while True:
                try:
                    old.get_nowait()
                except asyncio.QueueEmpty:
                    break
            try:
                old.put_nowait(None)
            except asyncio.QueueFull:
                pass
        return q, cid

    def detach(self, cid):
        if self._client_id != cid:
            return False
        self._queue = None
        self._client_id = ""
        pending, self._pending = self._pending, {}
        for slot in pending.values():
            if not slot.done():
                slot.set_result((False, "侧栏连接断了"))
        return True

    def attached(self):
        return self._queue is not None

    async def call(self, cmd, body, timeout):
        if self._queue is None:
            return False, "侧栏没连上：先在 Firefox 里打开 Miyu 面板（它启动时才会拨过来）"
        if len(self._pending) >= MAX_PENDING:
            return False, "本机在途命令太多（%d），先等这一批完成" % len(self._pending)
        self._seq += 1
        rid = "c" + str(self._seq)
        slot = self._get_loop().create_future()
        self._pending[rid] = slot
        frame = {"id": rid, "cmd": cmd}
        if body is not None:
            frame["body"] = body
        try:
            self._queue.put_nowait(frame)
        except asyncio.QueueFull:
            self._pending.pop(rid, None)
            return False, "侧栏收件队列满了，先等它处理完"
        try:
            return await asyncio.wait_for(asyncio.shield(slot), max(0.001, float(timeout)))
        except asyncio.TimeoutError:
            # 超时只是本机不再等；命令可能还在侧栏队列里。投一条 cancel 帧，
            # 让侧栏把未起跑的命令摘掉，避免“已经超时”的点击稍后真的落地。
            if not slot.done():
                slot.cancel()
            q = self._queue
            if q is not None:
                try:
                    q.put_nowait({"id": rid, "cancel": True})
                except asyncio.QueueFull:
                    pass
            return False, "等了 %d 秒没有结果：可能弹了确认条，去侧栏点一下" % int(timeout)
        finally:
            self._pending.pop(rid, None)

    def reply(self, rid, ok, text):
        slot = self._pending.pop(rid, None)
        if slot is None or slot.done():
            return False
        slot.set_result((bool(ok), str(text or "")))
        return True

    def status(self):
        return {"ok": True, "attached": self._queue is not None, "pending": len(self._pending)}


