// 计算样式快照：把 340px 视口里的样张逐元素导出关键计算样式，用于重构前后逐行 diff。
// 用法：node tools/_computed.mjs <样张html> <输出txt>
// 说明：侧栏真实宽度 340 低于 chromium 最小窗口，只有 iframe 才能得到正确视口。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error("用法: node tools/_computed.mjs <样张html> <输出txt>");
  process.exit(2);
}

const PROPS = [
  "width", "height", "color", "backgroundColor", "backgroundImage",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
  "borderTopColor", "borderLeftColor", "borderTopStyle", "borderLeftStyle",
  "borderTopLeftRadius", "borderTopRightRadius", "borderBottomRightRadius", "borderBottomLeftRadius",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "marginTop", "marginRight", "marginBottom", "marginLeft",
  "fontSize", "fontWeight", "lineHeight", "letterSpacing", "fontFamily",
  "textAlign", "whiteSpace", "overflow", "opacity", "boxShadow", "transform",
  "display", "position", "flexDirection", "gap", "rowGap", "columnGap",
  "alignItems", "justifyContent", "zIndex", "textTransform", "fontVariantNumeric",
  "visibility", "clipPath", "filter",
];

const page = path.basename(src);
const W = Number(process.env.SHOT_W || 340);
const wrapper = `<!doctype html><meta charset="utf-8">
<style>body{margin:0;background:#000}iframe{border:0;display:block}</style>
<pre id="__sig" style="display:none"></pre>
<iframe id="__f" src="${page}" style="width:${W}px;height:900px"></iframe>
<script>
const PROPS = ${JSON.stringify(PROPS)};
document.getElementById("__f").addEventListener("load", () => {
  const d = document.getElementById("__f").contentDocument;
  const w = d.defaultView;
  // 关掉 content-visibility：否则屏外元素用 intrinsic-size 估算，测出来的高度是噪声
  const kill = d.createElement("style");
  kill.textContent = "*{content-visibility:visible!important;contain:none!important}";
  d.head.appendChild(kill);
  d.documentElement.getBoundingClientRect();
  const rows = [];
  const walk = (el, p) => {
    const cs = w.getComputedStyle(el);
    rows.push(p + "\\t" + PROPS.map(k => cs[k]).join("|"));
    let i = 0;
    for (const c of el.children) walk(c, p + "/" + c.tagName.toLowerCase() + "[" + (i++) + "]");
  };
  walk(d.documentElement, "html");
  document.getElementById("__sig").textContent = rows.join("\\n");
  document.title = "SIG_READY_" + rows.length;
});
</script>`;

const wrapperPath = path.join(path.dirname(src), "__computed_wrapper.html");
fs.writeFileSync(wrapperPath, wrapper);

const dom = execFileSync("chromium", [
  "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
  "--window-size=560,940", "--virtual-time-budget=5000",
  "--allow-file-access-from-files", "--dump-dom", "file://" + wrapperPath,
], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });

const m = dom.match(/<pre id="__sig"[^>]*>([\s\S]*?)<\/pre>/);
if (!m) throw new Error("没拿到签名节点（iframe 可能跨域或未加载）");
const sig = m[1]
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
fs.writeFileSync(out, sig);
console.log("签名已写", out, sig.split("\n").length, "个元素");
