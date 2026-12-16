import math

from . import contracts


class CommandError(ValueError):
    pass


def spec():
    return contracts.commands()


def usage():
    return spec()["usage"]


def verb_table():
    return {v["verb"]: v["tool"] for v in spec()["verbs"]}


def _words(line):
    out = []
    cur = ""
    quote = ""
    for ch in str(line or ""):
        if quote:
            if ch == quote:
                quote = ""
                continue
            cur += ch
            continue
        if ch in ("'", '"'):
            quote = ch
            continue
        if ch.isspace():
            if cur:
                out.append(cur)
                cur = ""
            continue
        cur += ch
    if cur:
        out.append(cur)
    return out


def _num(text):
    try:
        n = float(text)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(n):
        return None
    return int(n) if n.is_integer() else n


def _index(text, label):
    n = _num(text)
    if n is None or not isinstance(n, int) or n < 1:
        raise CommandError(label + " 要是从 1 开始的正整数编号，例如 " + label + " 12")
    return n


def parse(cmd, body=""):
    line = str(cmd or "").strip()
    if not line:
        raise CommandError("空命令。用法：" + usage())
    parts = _words(line)
    verb = parts[0].lower()
    tool = verb_table().get(verb)
    if not tool:
        raise CommandError("没有这个命令「" + verb + "」。用法：" + usage())
    rest = parts[1:]
    text = str(body or "").strip()

    def num(i):
        return _num(rest[i]) if i < len(rest) else None

    def cursor():
        for t in rest:
            if t.startswith("cursor="):
                return _num(t[7:])
        return None

    def kv(items):
        out = {}
        for t in items:
            i = t.find("=")
            if i > 0:
                out[t[:i]] = t[i + 1:]
        return out

    if verb == "read":
        args = {}
        i = 0
        while i < len(rest):
            t = rest[i]
            if t in ("--compact", "-c"):
                args["compact"] = True
            elif t in ("--max-chars", "--max") and i + 1 < len(rest):
                n = _num(rest[i + 1])
                if n is not None:
                    args["max_chars"] = n
                i += 1
            elif t.startswith("--max-chars=") or t.startswith("--max="):
                n = _num(t.split("=", 1)[1])
                if n is not None:
                    args["max_chars"] = n
            elif t.startswith("cursor="):
                c = _num(t[7:])
                if c is not None:
                    args["cursor"] = c
            else:
                n = _num(t)
                if n is not None and "max_chars" not in args:
                    args["max_chars"] = n
            i += 1
        return tool, args
    if verb == "wait":
        args = {}
        i = 0
        while i < len(rest):
            t = rest[i]
            if t in ("--text", "--selector", "--timeout") and i + 1 < len(rest):
                val = rest[i + 1]
                i += 1
            elif "=" in t and t.split("=", 1)[0] in ("text", "selector", "timeout"):
                key, val = t.split("=", 1)
                t = "--" + key
            else:
                raise CommandError("wait 只认 --text/--selector/--timeout，例如 wait --text 加载完成 --timeout 5s")
            if t == "--timeout":
                raw = val.strip().lower()
                n = _num(raw[:-2]) if raw.endswith("ms") else _num(raw[:-1]) if raw.endswith("s") else _num(raw)
                if n is None:
                    raise CommandError("timeout 要数字，例如 5s / 5000ms")
                args["timeout_ms"] = int(n * 1000) if raw.endswith("s") else int(n)
            else:
                args[t[2:]] = val
            i += 1
        if not args.get("text") and not args.get("selector"):
            raise CommandError("wait 要 --text 或 --selector，例如 wait --text 加载完成 --timeout 5s")
        return tool, args
    if verb == "click":
        if len(rest) < 1:
            raise CommandError("click 要跟元素编号，例如 click 12")
        return tool, {"idx": _index(rest[0], "click")}
    if verb == "type":
        if len(rest) < 1:
            raise CommandError("type 要跟编号和文字，例如 type 3 你好")
        i = _index(rest[0], "type")
        submit = any(t in ("enter", "--enter") for t in rest)
        keep = [t for t in rest[1:] if t not in ("enter", "--enter")]
        if not keep:
            raise CommandError("type 缺文字，例如 type 3 你好")
        return tool, {"idx": i, "text": " ".join(keep), "submit": submit}
    if verb == "press":
        if not rest:
            raise CommandError("press 要跟键名，例如 press Enter")
        return tool, {"key": rest[0]}
    if verb == "scroll":
        direction = (rest[0] if rest else "down").lower()
        if direction not in ("up", "down", "top", "bottom"):
            raise CommandError("scroll 的方向只有 up/down/top/bottom")
        n = num(1)
        args = {"direction": direction}
        if n is not None:
            args["pages"] = n
        return tool, args
    if verb == "back":
        return tool, {}
    if verb == "open":
        if not rest:
            raise CommandError("open 要跟网址，例如 open https://example.com")
        # 与 JS 命令契约同口径：用户说“打开”默认前台可见；后台打开才显式 active=false。
        return tool, {"url": rest[0], "active": True}
    if verb == "tab":
        action = (rest[0] if rest else "list").lower()
        if action not in ("list", "switch", "new", "close"):
            raise CommandError("tab 的动作只有 list/switch/new/close")
        args = {"action": action}
        i = _index(rest[1], "tab") if len(rest) > 1 and _num(rest[1]) is not None else None
        if i is not None:
            args["id"] = i
        if action == "new":
            if len(rest) > 2:
                args["url"] = rest[2]
            elif len(rest) > 1 and i is None:
                args["url"] = rest[1]
        return tool, args
    if verb == "eval":
        if text:
            args = {"code": text}
            n = num(0)
            if n is not None:
                args["max_chars"] = n
        else:
            code = " ".join(rest)
            if not code:
                raise CommandError("eval 要跟 JS 源码，或用 body 传")
            args = {"code": code}
        return tool, args
    if verb == "html":
        html = text or " ".join(rest)
        if not html:
            raise CommandError("html 要跟 HTML，或用 body 传")
        return tool, {"html": html}
    if verb == "fetch":
        if not rest:
            raise CommandError("fetch 要跟网址")
        args = {"url": rest[0]}
        n = num(1)
        if n is not None:
            args["max_chars"] = n
        c = cursor()
        if c is not None:
            args["cursor"] = c
        return tool, args
    if verb == "act":
        if not rest:
            raise CommandError("act 要跟动作，例如 act click 12")
        action = rest[0].lower()
        args = {"action": action}
        args.update(kv(rest[1:]))
        # click_at / hover_at 是坐标动作，positional 的第二个参数是 x，不是 idx；
        # 旧逻辑会把 100 当元素编号，直接报“元素没了”。
        i = _index(rest[1], "act") if len(rest) > 1 and action not in ("click_at", "hover_at") and _num(rest[1]) is not None else None
        if i is not None:
            args["idx"] = i
        need = tuple(contracts.actions()["page"])
        if action in need and not any(k in args for k in ("idx", "selector", "by_text", "role")) and not ("x" in args and "y" in args):
            raise CommandError("act " + action + " 需要编号或 selector=/by_text=/role=")
        return tool, args
    if verb == "query":
        kind = (rest[0] if rest else "").lower()
        if kind not in ("text", "html", "links", "forms", "inputs", "selection", "attrs", "style", "outline", "count"):
            raise CommandError("query 的类型只有 text/html/links/forms/inputs/selection/attrs/style/outline/count")
        args = {"kind": kind}
        args.update(kv(rest[1:]))
        i = num(1)
        if i is not None:
            args["idx"] = i
        elif len(rest) > 1 and "=" not in rest[1]:
            args["selector"] = rest[1]
        return tool, args
    if verb == "storage":
        area = (rest[0] if rest else "").lower()
        action = (rest[1] if len(rest) > 1 else "").lower()
        if area not in ("cookie", "local", "session"):
            raise CommandError("storage 的区域只有 cookie/local/session")
        if action not in ("list", "get", "set", "remove", "clear"):
            raise CommandError("storage 的动作只有 list/get/set/remove/clear")
        args = {"area": area, "action": action}
        args.update(kv(rest[2:]))
        return tool, args
    if verb == "clip":
        action = (rest[0] if rest else "").lower()
        if action not in ("read", "write"):
            raise CommandError("clip 的动作只有 read/write")
        body = text or " ".join(rest[1:])
        if action == "write" and not body:
            raise CommandError("clip write 要跟文字，或用 body 传")
        return tool, ({"action": "write", "text": body} if action == "write" else {"action": "read"})
    if verb == "data":
        kind = (rest[0] if rest else "").lower()
        action = (rest[1] if len(rest) > 1 else "").lower()
        if kind not in ("downloads", "history", "bookmarks"):
            raise CommandError("data 的类别只有 downloads/history/bookmarks")
        if action not in ("list", "search", "add", "remove", "clear", "start", "cancel", "erase", "open"):
            raise CommandError("data 的动作不认识：" + action)
        args = {"kind": kind, "action": action}
        args.update(kv(rest[2:]))
        return tool, args
    if verb == "search":
        q = " ".join(rest)
        if not q:
            raise CommandError("search 要跟搜索词")
        return tool, {"query": q}
    raise CommandError("没有这个命令「" + verb + "」")


def check_fixtures():
    rows = spec()["fixtures"]
    bad = []
    for row in rows:
        expect_error = bool(row.get("expectError"))
        try:
            tool, args = parse(row.get("cmd", ""), row.get("body"))
        except CommandError as e:
            if not expect_error:
                bad.append((row, str(e)))
            continue
        if expect_error:
            bad.append((row, "应当报错却解析成了 " + tool))
            continue
        want = row.get("expect") or {}
        if tool != want.get("name") or args != want.get("args"):
            bad.append((row, "解析成了 " + tool + " " + repr(args)))
    return bad
