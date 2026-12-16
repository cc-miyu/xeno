#!/usr/bin/env python3
"""首屏与落屏的真实浏览器基线（Firefox headless）。

为什么单独有这一支：`bench/*.bench.mjs` 都是 Node/jsdom 里面的函数级微基准，
量得到算法，量不到"打开侧栏到看见"和"流式落屏有没有长帧"。jsdom 没有布局、
没有绘制、没有合成，滚动和追加文本的真实代价必须先到浏览器里量。

口径（写结论时照抄这几条，别扩大）：

- 数据来自 `dist/sidebar.html`，`file://` 直接打开，**不含**网络下载、
  扩展宿主进程、真实 background 端口对端；面板收到的 ack 是就地回环。
- 运行环境是当前这台机器上的 Firefox 151.0 headless，不是 Celeron G3900 /
  HD610 / 4GB 的真机；数字用于**同一台机器上的改动前后对比**，不要当作
  用户设备上的绝对值。
- `firstFrame` 取 load 之后第一次 rAF，只作参考；判断首屏看 `fcp` 和
  `appMount`（面板 DOM 第一次有子节点）。

用法：

    python3 bench/boot-render.bench.py                       # 默认 3 轮、420×900
    python3 bench/boot-render.bench.py --rounds 5
    python3 bench/boot-render.bench.py --width 320 --height 700
    python3 bench/boot-render.bench.py --blocks 200          # 流式块数
    python3 bench/boot-render.bench.py --json out.json

依赖：Playwright 的 python 包 + 本地 Firefox。Firefox 路径默认取
`~/.cache/ms-playwright/firefox-*/firefox/firefox`，可用 `--firefox` 覆盖。
"""

import argparse
import asyncio
import glob
import json
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_URL = "file://" + os.path.join(ROOT, "dist", "sidebar.html")


def find_firefox():
    hits = sorted(glob.glob(os.path.expanduser("~/.cache/ms-playwright/firefox-*/firefox/firefox")))
    return hits[-1] if hits else None


# 面板要能起来，必须让 window.browser 看起来像扩展宿主。这里只够 mount 用：
# connect 返回一个就地回环的 port（发出去的消息 microtask 里再喂回来），
# storage 用内存对象，getManifest 给版本号。不做真实协议，也不模拟后台。
STUB = """
(() => {
  const listeners = [];
  const port = {
    postMessage(m) {
      window.__sent = (window.__sent || 0) + 1;
      queueMicrotask(() => {
        for (const fn of listeners) { try { fn({ type: "ack", payload: m }); } catch (_) {} }
      });
    },
    onMessage: { addListener(fn) { listeners.push(fn); } },
    onDisconnect: { addListener() {} },
    disconnect() {},
  };
  const store = {};
  const browser = {
    runtime: {
      getManifest: () => ({ version: "25.0.7", manifest_version: 2 }),
      connect: () => port,
      sendMessage: () => Promise.resolve({ ok: true }),
      onMessage: { addListener() {} },
      getURL: (p) => p,
      lastError: null,
    },
    storage: {
      local: {
        get: (k) => Promise.resolve(typeof k === "string" ? { [k]: store[k] } : store),
        set: (o) => { Object.assign(store, o); return Promise.resolve(); },
        remove: () => Promise.resolve(),
      },
    },
    tabs: { query: () => Promise.resolve([]), create: () => Promise.resolve({}) },
    sidebarAction: { close() {}, open() {} },
    theme: { onUpdated: { addListener() {} } },
  };
  window.browser = browser;
  window.chrome = browser;

  // 面板 DOM 第一次有子节点 = 用户可以看见内容的时刻。
  const ob = new MutationObserver(() => {
    const app = document.getElementById("app");
    if (app && app.children.length) { performance.mark("app-mount"); ob.disconnect(); }
  });
  ob.observe(document, { childList: true, subtree: true });
})();
"""

PROBE = """
async () => {
  const r = { frames: [] };
  r.firstFrame = await new Promise((res) => requestAnimationFrame(() => res(performance.now())));

  // 空闲 90 帧：看有没有后台在每帧干活（17ms 是 60fps，明显超了就是有问题）
  r.frames = await new Promise((res) => {
    const gaps = []; let last = performance.now(); let n = 0;
    const tick = () => {
      const now = performance.now(); gaps.push(now - last); last = now;
      if (++n < 90) requestAnimationFrame(tick); else res(gaps);
    };
    requestAnimationFrame(tick);
  });

  const nav = performance.getEntriesByType("navigation")[0] || {};
  const paint = performance.getEntriesByType("paint").find((p) => p.name === "first-contentful-paint");
  const mount = performance.getEntriesByType("mark").find((m) => m.name === "app-mount");
  const app = document.getElementById("app");
  r.dcl = nav.domContentLoadedEventEnd || 0;
  r.load = nav.loadEventEnd || 0;
  r.fcp = paint ? paint.startTime : 0;
  r.appMount = mount ? mount.startTime : 0;
  r.domNodes = app ? app.querySelectorAll("*").length : 0;
  r.cssRules = 0;
  for (const s of document.styleSheets) { try { r.cssRules += s.cssRules.length; } catch (_) {} }
  r.sheets = document.styleSheets.length;
  return r;
}
"""

# 流式落屏：每 40ms 追加一块，同时把滚动条推到底，和 background 侧的合流节奏一致。
STREAM = """
async (n) => {
  const inner = document.querySelector(".inner") || document.querySelector("[data-stream] .inner");
  if (!inner) return { error: "没找到 .inner，sidebar 结构变了？" };
  const box = inner.closest("[data-stream]") || inner.parentElement;
  const gaps = []; let last = performance.now(); let stop = false;
  const tick = () => {
    const now = performance.now(); gaps.push(now - last); last = now;
    if (!stop) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    const d = document.createElement("div");
    d.textContent = "第 " + i + " 段流式正文，用来量低端核显上的落屏与滚动成本。";
    inner.appendChild(d);
    box.scrollTop = box.scrollHeight;
    await new Promise((r) => setTimeout(r, 40));
  }
  stop = true;
  await new Promise((r) => setTimeout(r, 60));
  gaps.sort((a, b) => a - b);
  const q = (p) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))];
  return {
    blocks: n, wall: performance.now() - t0, frames: gaps.length,
    p50: q(0.5), p95: q(0.95), max: gaps[gaps.length - 1],
    jank: gaps.filter((g) => g > 32).length,
  };
}
"""


async def run(url, rounds, width, height, blocks, firefox, quiet):
    from playwright.async_api import async_playwright

    out = []
    async with async_playwright() as p:
        br = await p.firefox.launch(executable_path=firefox, headless=True)
        for i in range(rounds):
            ctx = await br.new_context(viewport={"width": width, "height": height})
            page = await ctx.new_page()
            errs = []
            page.on("pageerror", lambda e: errs.append(str(e)))
            await page.add_init_script(STUB)
            await page.goto(url, wait_until="load")
            await page.wait_for_timeout(400)
            r = await page.evaluate(PROBE)
            r["stream"] = await page.evaluate(STREAM, blocks)
            r["errors"] = errs[:3]
            r["round"] = i
            out.append(r)
            if not quiet:
                idle = sorted(r["frames"])
                print(
                    "round %d: appMount=%.0f fcp=%.0f dcl=%.0f | idle p50=%.1f p95=%.1f | nodes=%d rules=%d sheets=%d"
                    % (i, r["appMount"], r["fcp"], r["dcl"],
                       idle[len(idle) // 2], idle[int(len(idle) * 0.95)],
                       r["domNodes"], r["cssRules"], r["sheets"])
                )
                s = r["stream"]
                if "error" in s:
                    print("          stream: " + s["error"])
                else:
                    print("          stream %d 块 %.0fms: frames=%d p50=%.1f p95=%.1f max=%.1f jank(>32ms)=%d"
                          % (s["blocks"], s["wall"], s["frames"], s["p50"], s["p95"], s["max"], s["jank"]))
                if r["errors"]:
                    print("          pageerrors: " + "; ".join(r["errors"]))
            await ctx.close()
        await br.close()
    return out


def summary(rows):
    def med(key):
        vals = [r[key] for r in rows if isinstance(r.get(key), (int, float)) and r[key]]
        return statistics.median(vals) if vals else 0
    st = [r["stream"] for r in rows if "error" not in r["stream"]]
    return {
        "rounds": len(rows),
        "appMountMs": round(med("appMount"), 1),
        "fcpMs": round(med("fcp"), 1),
        "dclMs": round(med("dcl"), 1),
        "domNodes": rows[0]["domNodes"],
        "cssRules": rows[0]["cssRules"],
        "stream": {
            "blocks": st[0]["blocks"] if st else 0,
            "p50Ms": round(statistics.median([s["p50"] for s in st]), 1) if st else 0,
            "p95Ms": round(statistics.median([s["p95"] for s in st]), 1) if st else 0,
            "jankFrames": sum(s["jank"] for s in st),
        },
    }


BLANK = (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>noise</title>'
    "</head><body><div id=\"app\">hi</div></body></html>"
)


def blank_url():
    """空白页拿来做底噪：headless 里拉起一个浏览器进程/内容进程本身就要一两百毫秒，
    不把这个减掉，就会把浏览器启动时间当成"侧栏首屏慢"。"""
    import tempfile
    p = os.path.join(tempfile.gettempdir(), "miyu-boot-noise.html")
    with open(p, "w", encoding="utf-8") as f:
        f.write(BLANK)
    return "file://" + p


def main():
    ap = argparse.ArgumentParser(description="首屏与落屏的真实浏览器基线")
    ap.add_argument("--url", default=DEFAULT_URL)
    ap.add_argument("--rounds", type=int, default=3)
    ap.add_argument("--width", type=int, default=420)
    ap.add_argument("--height", type=int, default=900)
    ap.add_argument("--blocks", type=int, default=60)
    ap.add_argument("--firefox", default=find_firefox())
    ap.add_argument("--json", default="")
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--noise", action="store_true",
                    help="额外跑一次空白页，把浏览器启动底噪减掉，给出页面自身的 FCP")
    a = ap.parse_args()

    if not a.firefox or not os.path.exists(a.firefox):
        sys.exit("找不到 Firefox；用 --firefox 指定可执行文件")
    if not os.path.exists(a.url.replace("file://", "")):
        sys.exit("找不到页面：" + a.url + "；先 npm run build")

    rows = asyncio.run(run(a.url, a.rounds, a.width, a.height, a.blocks, a.firefox, a.quiet))
    s = summary(rows)
    if not a.quiet:
        print("\n中位：appMount %sms · FCP %sms · DCL %sms · DOM %d 节点 · CSS %d 规则"
              % (s["appMountMs"], s["fcpMs"], s["dclMs"], s["domNodes"], s["cssRules"]))
        print("流式：%d 块 p50 %sms p95 %sms，长帧 %d 个" % (s["stream"]["blocks"], s["stream"]["p50Ms"], s["stream"]["p95Ms"], s["stream"]["jankFrames"]))

    if a.noise:
        noise = summary(asyncio.run(run(blank_url(), 3, a.width, a.height, 0, a.firefox, True)))
        s["noiseFcpMs"] = round(noise["fcpMs"], 1)
        s["netFcpMs"] = round(max(0.0, s["fcpMs"] - noise["fcpMs"]), 1)
        s["netAppMountMs"] = round(max(0.0, s["appMountMs"] - noise["dclMs"]), 1)
        if not a.quiet:
            print("底噪（空白页）：FCP %sms" % s["noiseFcpMs"])
            print("页面自身：FCP %sms · 骨架解析 %sms  ← 这两个才是能优化的部分"
                  % (s["netFcpMs"], s["netAppMountMs"]))

    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump({"summary": s, "rounds": rows, "url": a.url,
                       "viewport": [a.width, a.height], "firefox": a.firefox}, f, ensure_ascii=False, indent=2)
        print("写到 " + a.json)


if __name__ == "__main__":
    main()
