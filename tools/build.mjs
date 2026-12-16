import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT_DIST = path.join(ROOT, "dist");
const PRIV = process.argv.includes("--privileged");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const { PANEL_HTML } = await import("../src/services/ui.shell/impl/markup.js");
const watch = process.argv.includes("--watch");

// 只有测试/门禁用的 fixture 不进入生产 bundle；源 contracts 保持完整。
const stripTestFixtures = {
  name: "strip-test-fixtures",
  setup(build) {
    build.onLoad({ filter: /contracts[\\/]commands\.json$/ }, (args) => {
      const data = JSON.parse(fs.readFileSync(args.path, "utf8"));
      delete data.fixtures;
      return { contents: JSON.stringify(data), loader: "json" };
    });
    // service.json 只保留内核真正读取的字段；不要把 20 份完整清单塞进 bg.bundle。
    // 构建期仍先校验核心字段，避免坏清单绕过源码检查。
    build.onLoad({ filter: /services[\\/].*[\\/]service\.json$/ }, (args) => {
      const data = JSON.parse(fs.readFileSync(args.path, "utf8"));
      for (const k of ["id", "version", "provides", "requires", "grants"]) {
        if (!(k in data)) throw new Error(args.path + " 缺字段 " + k);
      }
      return { contents: JSON.stringify(data), loader: "json" };
    });
  },
};

const ENTRIES = [
  { in: "src/entries/background.js", out: "bg.bundle.js", platform: "browser", global: "MiyuBG" },
  { in: "src/entries/content-boot.js", out: "page.bundle.js", platform: "browser", global: "MiyuPage" },
  { in: "src/entries/panel.js", out: "app.bundle.js", platform: "browser", global: "MiyuApp" },
  { in: "src/workers/net.worker.js", out: "net.worker.js", platform: "browser", global: "MiyuNetWorker" },
];

// 两种构建：默认**可移植**，`--privileged` 才带特权层。
// 理由（FF 151 源码实测）：AddonSettings.EXPERIMENTS_ENABLED 只有在
//   !MOZ_REQUIRE_SIGNING || NIGHTLY_BUILD || MOZ_DEV_EDITION || isInAutomation
// 时才读 pref，否则编译期就是常量 false。也就是说：带 experiment_apis 的包
// 在"正式发行版"上**根本装不上**。所以特权能力必须是可选构建，不能是默认构建，
// 否则等于把"只能在开发者版用"焊死进主包。
export function manifest(priv) {
  return {
    manifest_version: 2,
    name: "Xeno 侧栏",
    version: pkg.version,
    description: "逻辑微内核 + 20 个运行时服务 + 页面动作。Alt+M 唤出。",
    sidebar_action: {
      default_panel: "sidebar.html",
      default_title: "Xeno",
      default_icon: "icons/16.png",
    },
    icons: { 16: "icons/16.png", 48: "icons/48.png", 96: "icons/96.png", 128: "icons/128.png" },
    background: { scripts: ["bg.bundle.js"], persistent: true },
    // 页面脚本不在每个标签页常驻。browser.tabs.ask 在第一次真正要读/点页面时
    // 用 executeScript 注入 page.bundle.js；普通网页因此少背一份 53KB 脚本。
    // webRequest + webRequestBlocking：在 net.worker 的 GET 重定向落到
    // 本机/内网/元数据地址前取消请求（redirect:"manual" 在 Firefox 拿不到 Location）。
    // dns：在请求发出前检查域名解析结果，拦 DNS 指向私网/环回的绕过。
    permissions: ["tabs", "activeTab", "storage", "downloads", "history", "bookmarks", "cookies", "clipboardWrite", "clipboardRead", "menus", "dns", "webRequest", "webRequestBlocking", "<all_urls>"].concat(priv ? ["xenoTrusted"] : []),
    // 特权层：让动作走进 Gecko 的事件管线（isTrusted: true）。
    // 这是"增强"不是"前提"——两条 about:config 没开时它整个不存在，
    // 上层自动降级到合成事件，并在回执里说清降级了。
    // 代价写在这里，免得以后有人以为它免费：不能上 AMO 分发。
    ...(priv ? {
      experiment_apis: {
        xenoTrusted: {
          schema: "experiment/schema.json",
          parent: { scopes: ["addon_parent"], paths: [["xenoTrusted"]], script: "experiment/api.js" },
        },
      },
    } : {}),
    commands: {
      _execute_sidebar_action: { suggested_key: { default: "Alt+M" }, description: "唤出 Xeno 侧栏" },
    },
    browser_specific_settings: { gecko: { id: "miyu-sidebar@local", strict_min_version: "115.0" } },
  };
}

async function copyStatic(out, esbuild, priv) {
  fs.cpSync(path.join(ROOT, "extension/icons"), path.join(out, "icons"), { recursive: true });
  // 头像走独立文件：24px 显示由 CSS 裁切，不把二进制塞进 HTML/bundle。
  fs.cpSync(path.join(ROOT, "extension/assets"), path.join(out, "assets"), { recursive: true });
  fs.rmSync(path.join(out, "styles"), { recursive: true, force: true });
  // 侧栏 CSS 输出成独立文件，不再内联进 HTML。
  // 内联 62KB 的代价：每次开侧栏都要重新解析一遍样式，改一行 CSS 整页缓存全失效，
  // 而扩展页读自己的同源文件没有网络往返，浏览器还能按文件缓存。
  // 顺序必须保持 tokens → layout → motion → aurora，不能按目录字母序。
  const sheets = ["tokens.css", "layout.css", "motion.css", "aurora.css"];
  fs.mkdirSync(path.join(out, "styles"), { recursive: true });
  for (const name of sheets) {
    const code = fs.readFileSync(path.join(ROOT, "extension/styles", name), "utf8");
    const res = await esbuild.transform(code, { loader: "css", minify: true, legalComments: "none", charset: "utf8" });
    fs.writeFileSync(path.join(out, "styles", name), res.code);
  }
  // sidebar.html 里本来就有这 4 个 <link>，原样保留，不再删掉再塞回 <style>。
  const html = fs.readFileSync(path.join(ROOT, "extension/sidebar.html"), "utf8")
    .replace('<div id="app"></div>', `<div id="app">${PANEL_HTML.replace(/>\s+</g, "><")}</div>`);
  fs.writeFileSync(path.join(out, "sidebar.html"), html);
  // 官网页是一个独立标签页：21 个演示只在这一页加载，不进侧栏常驻 DOM。
  // 页面 CSS 内联；脚本留下独立文件，Firefox MV2 的 CSP 禁止内联脚本。
  const labSheets = ["tokens.css", "lab.css", "motion-polish.css"];
  const labCss = [];
  for (const name of labSheets) {
    const code = fs.readFileSync(path.join(ROOT, "extension/styles", name), "utf8");
    const res = await esbuild.transform(code, { loader: "css", minify: true, legalComments: "none", charset: "utf8" });
    labCss.push(res.code);
  }
  let lab = fs.readFileSync(path.join(ROOT, "extension/motion.html"), "utf8");
  lab = lab.replace(/\n\s*<link rel="stylesheet" href="styles\/[^"]+">/g, "");
  lab = lab.replace("</head>", "<style>\n" + labCss.join("\n") + "\n</style>\n</head>");
  const labJs = await esbuild.transform(fs.readFileSync(path.join(ROOT, "extension/motion.js"), "utf8"), {
    loader: "js", minify: true, legalComments: "none", charset: "utf8", target: ["firefox115"],
  });
  fs.writeFileSync(path.join(out, "motion.js"), labJs.code);
  fs.writeFileSync(path.join(out, "motion.html"), lab);
  // 特权层原样拷过去：它跑在父进程，不能被 esbuild 打包（要保留 ChromeUtils.importESModule 的原貌）。
  // 可移植构建不带它：没有 experiment_apis 声明的包，装在哪都不会因为清单被拒。
  if (priv) fs.cpSync(path.join(ROOT, "extension/experiment"), path.join(out, "experiment"), { recursive: true });
  fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(manifest(priv)) + "\n");
}

const RELAY_PORT = JSON.parse(fs.readFileSync(path.join(ROOT, "contracts/relay.json"), "utf8")).defaultPort;

async function buildOnce(esbuild, priv) {
  const DIST = priv ? path.join(ROOT, "dist-priv") : ROOT_DIST;
  fs.mkdirSync(DIST, { recursive: true });
  const status = { version: pkg.version, outputs: [] };
  for (const e of ENTRIES) {
    const res = await esbuild.build({
      entryPoints: [path.join(ROOT, e.in)],
      bundle: true,
      write: false,
      format: "iife",
      globalName: e.global,
      platform: e.platform,
      target: ["firefox115"],
      charset: "utf8",
      legalComments: "none",
      minify: true,
      logLevel: "silent",
      loader: { ".json": "json" },
      define: { __RELAY_PORT__: JSON.stringify(String(RELAY_PORT)) },
      plugins: [stripTestFixtures],
    });
    const file = path.join(DIST, e.out);
    fs.writeFileSync(file, res.outputFiles[0].text);
    status.outputs.push({ file: e.out, bytes: fs.statSync(file).size });
  }
  await copyStatic(DIST, esbuild, priv);
  const size = fs.statSync(path.join(DIST, "bg.bundle.js")).size;
  console.log("  ✓ 版本 " + status.version + " · " + status.outputs.map((o) => o.file + " " + (o.bytes / 1024).toFixed(1) + "KB").join(" · "));
  console.log("  ✓ 清单 " + path.basename(DIST) + "/manifest.json" + (priv ? "（特权层已带）" : "（可移植，无特权层）"));
  return { status, size };
}

async function main() {
  let esbuild;
  try {
    esbuild = await import("esbuild");
  } catch (e) {
    console.error("  缺 esbuild：先 npm i");
    throw e;
  }
  await buildOnce(esbuild, PRIV);
  if (watch) {
    const { watch: watchFs } = await import("node:fs");
    let timer = null;
    watchFs(path.join(ROOT, "src"), { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        buildOnce(esbuild, PRIV).catch((e) => console.error("build failed", e.message));
      }, 120);
    });
    console.log("  监听 src/ 中，改一下就重打");
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error("build failed:", (e && e.message) || e); process.exit(1); });
