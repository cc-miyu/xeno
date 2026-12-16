// 生成一张"静态样张"：用 dist/sidebar.html 的真实 markup 和真实 CSS，
// 只把 app.bundle.js 换成手写示例内容，用来肉眼核对视觉改动。
import fs from "node:fs";

const src = fs.readFileSync("dist/sidebar.html", "utf8");
let html = src.replace(/<script src="app\.bundle\.js"><\/script>/, "");

const sample = `
<div class="inner">
  <div class="welcome" data-welcome hidden></div>

  <div class="who"><span class="avatar ai"><svg viewBox="0 0 24 24"><circle cx="5.5" cy="7" r="1.5"></circle><circle cx="17" cy="5.5" r="1"></circle><circle cx="14.5" cy="17" r="1.2"></circle><path d="M7 7.8 16 6.1M17 6.5 14.6 15.8"></path></svg></span><b>Miyu</b><span class="time">14:02</span><span class="state">正在读</span></div>

  <div class="tool run"><span class="nm">read</span><span class="tx">· 读这一页的正文</span></div>

  <div class="thinking">
    <div class="think-head">思考 · 142 字</div>
    <div class="think-live">先看标题和正文主干，再决定要不要抓侧栏。这个页面有 3 个 article，取最长那个。</div>
  </div>

  <div class="bubble ai">这一页讲的是浏览器扩展的权限模型。核心是三件事：manifest 里声明的权限、运行时向用户申请的权限、以及每个 API 自己的细粒度授权。

我把正文按小节拆开放在下面，你可以直接问其中一段。</div>

  <div class="acts"><button class="act">继续读</button><button class="act">总结成 5 条</button><button class="act">翻成英文</button></div>

  <div class="who"><span class="avatar me"></span><b>你</b><span class="time">14:03</span></div>
  <div class="me-row"><div class="bubble me">那第三段说的「optional permissions」和安装时申请有什么区别？</div></div>
  <div class="stamp right">14:03</div>

  <div class="tool"><span class="nm">tab</span><span class="tx">· 当前窗口 6 个标签</span></div>

  <div class="err-box"><span class="code">E_TOOL_ARGS</span>这个页面上没有找到 id=main 的元素。同名的有 2 个，请给出更具体的选择器。</div>

  <div class="tool bad"><span class="nm">wait</span><span class="tx">· 等满了 5 秒也没等到</span></div>

  <div class="bubble ai">上面那条是参数问题，不是权限问题。改一下选择器就能继续。</div>
</div>`;

html = html.replace(/<div class="stream" data-stream[^>]*>[\s\S]*?<\/div><div class="composer">/,
  `<div class="stream" data-stream role="region" aria-label="对话内容">${sample}</div><div class="composer">`);

// 顶栏处于"有模型"的状态
html = html.replace('<span data-model-label>选模型</span>', '<span data-model-label>gpt-5 . high</span>');
html = html.replace('class="dot idle"', 'class="dot"');
html = html.replace('<div class="foot-version">Miyu <b data-version>—</b>', '<div class="foot-version">Miyu <b data-version>26.0.14</b>');
// 输入框有内容：只在闭合标签前插入，不动属性
html = html.replace('aria-describedby="composer-hint"></textarea>', 'aria-describedby="composer-hint">那这两条路在 manifest 里怎么写</textarea>');

// 一条提示
html = html.replace('<div class="toast-stack" data-toast-stack aria-live="polite" aria-atomic="false"></div>',
  `<div class="toast-stack" data-toast-stack aria-live="polite" aria-atomic="false"><div class="toast"><div class="toast-text">已读 1 个页面 · 4 212 字</div><i class="toast-bar"></i></div></div>`);

const out = process.argv[2] || "/tmp/shot.html";
fs.writeFileSync(out, html);
console.log("样张已写", (html.length / 1024).toFixed(1), "KB");

// 侧栏真实宽度 340 低于 chromium 最小窗口(500px)，用 iframe 造出真实视口
const W = Number(process.env.SHOT_W || 340), H = Number(process.env.SHOT_H || 780);
const framePath = out.replace(/\.html$/, "-frame.html");
fs.writeFileSync(framePath,
  `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0b1412;overflow:hidden">` +
  `<iframe src="${out.split("/").pop()}" style="width:${W}px;height:${H}px;border:0;display:block"></iframe>`);
console.log("外框已写", framePath, W + "x" + H, "→ 截图后裁左侧", W, "px");
