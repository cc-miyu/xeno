// gpu.compute — 只做“像素级、数据并行”的活。
//
// 核显不是第二个 CPU：DOM、网络、协议、排序、SSE 解析仍然留在主线程。
// 这里只把截图缩放、灰度化和对比度拉伸交给 WebGL，让 HD610 的 EU
// 真正跑 fragment shader；没有 WebGL 时退回 Canvas2D，绝不把失败伪装成 GPU。
//
// 这个模块故意不在启动时建上下文：Firefox 对隐藏的 background page 可能
// 只给软件 WebGL，过早建上下文既费显存又可能被 blocklist 拒掉。第一次真正
// 要处理截图时才 probe，并把真实 renderer 写进结果，方便区分“用了 WebGL”
// 与“用了核显”。
import { nowMs as now } from "../../../core/index.js";

const VERT = "attribute vec2 p;varying vec2 uv;void main(){uv=(p+1.0)*0.5;gl_Position=vec4(p,0.0,1.0);}";
const FRAG = [
  "precision mediump float;",
  "varying vec2 uv;",
  "uniform sampler2D tex;",
  "uniform float gray;",
  "uniform float contrast;",
  "uniform float bias;",
  "void main(){",
  "  vec4 c=texture2D(tex,uv);",
  "  if(gray>0.5){",
  "    float y=dot(c.rgb,vec3(0.2126,0.7152,0.0722));",
  "    y=(y-0.5)*contrast+0.5+bias;",
  "    c=vec4(vec3(clamp(y,0.0,1.0)),1.0);",
  "  } else { c.a=1.0; }",
  "  gl_FragColor=c;",
  "}",
].join("");
const MODE = { color: 0, gray: 1 };

export function boxFor(w, h, maxWidth) {
  const width = Math.max(1, Math.round(Number(w) || 0));
  const height = Math.max(1, Math.round(Number(h) || 0));
  const cap = Math.max(1, Math.round(Number(maxWidth) || width));
  if (width <= cap) return { width, height, scaled: false };
  const nextH = Math.max(1, Math.round(height * cap / width));
  return { width: cap, height: nextH, scaled: true };
}

export function isHardwareRenderer(name) {
  const s = String(name || "").toLowerCase();
  if (!s) return false;
  // SwiftShader/llvmpipe 也会给出一个 WebGL renderer，但那不是核显。
  return !/swiftshader|llvmpipe|softpipe|software|angle \(.*(swiftshader|software)/.test(s);
}

function makeGl(doc) {
  if (!doc || typeof doc.createElement !== "function") return null;
  let canvas;
  try { canvas = doc.createElement("canvas"); } catch (e) { return null; }
  const opts = {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: "low-power",
  };
  let gl = null;
  try { gl = canvas.getContext("webgl", opts) || canvas.getContext("experimental-webgl", opts); }
  catch (e) { gl = null; }
  if (!gl) return null;
  const shader = (type, src) => {
    let s = null;
    try {
      s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        // 编译失败只返回 null，由上层回退 Canvas2D；不得伪造 GPU 成功。
        gl.deleteShader(s);
        return null;
      }
      return s;
    } catch (e) {
      if (s) gl.deleteShader(s);
      return null;
    }
  };
  let program = null;
  const v = shader(gl.VERTEX_SHADER, VERT);
  const f = shader(gl.FRAGMENT_SHADER, FRAG);
  if (!v || !f) {
    if (v) gl.deleteShader(v); if (f) gl.deleteShader(f);
    return null;
  }
  program = gl.createProgram();
  gl.attachShader(program, v);
  gl.attachShader(program, f);
  gl.linkProgram(program);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  const uni = {
    tex: gl.getUniformLocation(program, "tex"),
    gray: gl.getUniformLocation(program, "gray"),
    contrast: gl.getUniformLocation(program, "contrast"),
    bias: gl.getUniformLocation(program, "bias"),
  };
  // 纹理对象和采样参数只与上下文有关；每张截图重建一次是白付 GL 分配与五次状态调用。
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || "");
  const vendor = String((ext && gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) || gl.getParameter(gl.VENDOR) || "");
  const maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
  return {
    canvas, gl, program, buf, uni, tex,
    info: { api: "webgl", renderer, vendor, hardware: isHardwareRenderer(renderer), maxTexture },
  };
}

function loadImage(doc, src) {
  return new Promise((resolve, reject) => {
    const view = doc && doc.defaultView;
    const Ctor = view && view.Image;
    if (!Ctor) { reject("no Image"); return; }
    const img = new Ctor();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (ok) resolve(img); else reject("image decode failed");
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = String(src || "");
    if (typeof img.decode === "function") {
      img.decode().then(() => finish(true)).catch(() => { /* best-effort：decode 失败由 img.onerror 兜底 */ });
    }
  });
}

function fallback2D(doc, img, box, quality, t0) {
  try {
    const canvas = doc.createElement("canvas");
    canvas.width = box.width;
    canvas.height = box.height;
    const g = canvas.getContext("2d");
    if (!g) return { image: String(img.src || ""), path: "none", width: box.width, height: box.height, ms: 0, error: "no 2d" };
    g.drawImage(img, 0, 0, box.width, box.height);
    return {
      image: canvas.toDataURL("image/jpeg", quality),
      path: "2d", width: box.width, height: box.height,
      ms: Math.round((now() - t0) * 10) / 10,
    };
  } catch (e) {
    return { image: String(img.src || ""), path: "none", width: box.width, height: box.height, ms: 0, error: String((e && e.message) || e).slice(0, 120) };
  }
}

// 无 WebGL 时的纯 Canvas2D 缩放。单独放在这里，vision.js 不直接碰
// getImageData/drawImage/toDataURL；这样审计能证明所有像素 API 都在
// 一个适配层里，而不是散落在业务模块。
async function canvasFallback(doc, data, options) {
  const opt = Object.assign({ maxWidth: 960, mode: "color", quality: 0.82 }, options || {});
  const src = String(data || "");
  if (!src) return { image: "", path: "none", width: 0, height: 0, ms: 0, error: "empty image" };
  const t0 = now();
  let img;
  try { img = await loadImage(doc, src); }
  catch (e) { return { image: src, path: "none", width: 0, height: 0, ms: Math.round((now() - t0) * 10) / 10, error: String(e).slice(0, 120) }; }
  const w = Number(img.naturalWidth || img.width) || 0;
  const h = Number(img.naturalHeight || img.height) || 0;
  if (!w || !h) return { image: src, path: "none", width: 0, height: 0, ms: 0, error: "zero size" };
  const box = boxFor(w, h, opt.maxWidth);
  if (!box.scaled) return { image: src, path: "none", width: w, height: h, ms: Math.round((now() - t0) * 10) / 10, skipped: true };
  return fallback2D(doc, img, box, opt.quality, t0);
}

export function createCompute(opts) {
  const o = opts || {};
  const doc = o.document || (typeof document !== "undefined" ? document : null);
  let cache = null;
  let last = null;

  function context() {
    if (cache && cache.gl) return cache;
    if (!doc) return null;
    cache = makeGl(doc);
    if (cache && cache.canvas && typeof cache.canvas.addEventListener === "function") {
      // 驱动重置后旧 canvas 不能再画；下一次调用重新建，不让整个进程卡在坏上下文。
      cache.canvas.addEventListener("webglcontextlost", () => { cache = null; }, false);
    }
    return cache;
  }

  function info() {
    const c = context();
    return c ? Object.assign({ available: true }, c.info) : {
      available: false, api: "none", renderer: "", vendor: "", hardware: false, maxTexture: 0,
      reason: doc ? "WebGL 上下文不可用" : "没有 document",
    };
  }

  async function image(data, options) {
    const opt = Object.assign({ maxWidth: 960, mode: "color", contrast: 1.12, bias: 0, quality: 0.82 }, options || {});
    const src = String(data || "");
    if (!src) return { image: "", path: "none", width: 0, height: 0, ms: 0, error: "empty image" };
    const t0 = now();
    let img;
    try { img = await loadImage(doc, src); }
    catch (e) { return { image: src, path: "none", width: 0, height: 0, ms: Math.round((now() - t0) * 10) / 10, error: String((e && e.message) || e).slice(0, 120) }; }
    const w = Number(img.naturalWidth || img.width) || 0;
    const h = Number(img.naturalHeight || img.height) || 0;
    if (!w || !h) return { image: src, path: "none", width: 0, height: 0, ms: 0, error: "zero size" };
    const c = context();
    // 缩放上限还要跟 MAX_TEXTURE_SIZE 取 min：否则超大截图先 texImage2D 失败再回退，白走一次失败路径。
    const texCap = (c && c.info && c.info.maxTexture) || 8192;
    const box = boxFor(w, h, Math.min(Number(opt.maxWidth) || 960, texCap));
    const mode = opt.mode === "gray" || opt.mode === "grayscale" ? 1 : (MODE[opt.mode] ?? 0);
    // 纯缩放且原图没超过上限时，重新编码只会掉画质；直接返回原图。
    if (mode === 0 && !box.scaled) return { image: src, path: "none", width: w, height: h, ms: Math.round((now() - t0) * 10) / 10, skipped: true };

    if (!c || !c.gl) return fallback2D(doc, img, box, opt.quality, t0);
    try {
      const gl = c.gl;
      if (typeof gl.isContextLost === "function" && gl.isContextLost()) { cache = null; return fallback2D(doc, img, box, opt.quality, t0); }
      const tex = c.tex;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      c.canvas.width = box.width;
      c.canvas.height = box.height;
      gl.viewport(0, 0, box.width, box.height);
      gl.useProgram(c.program);
      gl.uniform1i(c.uni.tex, 0);
      gl.uniform1f(c.uni.gray, mode);
      gl.uniform1f(c.uni.contrast, Number(opt.contrast) || 1);
      gl.uniform1f(c.uni.bias, Number(opt.bias) || 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // 不再显式 gl.finish()：toDataURL 的读回本身就是同步点，先 finish 再多等一次 GPU 完成。
      const out = c.canvas.toDataURL("image/jpeg", Number(opt.quality) || 0.82);
      last = Object.assign({ image: out, path: "webgl", width: box.width, height: box.height, ms: Math.round((now() - t0) * 10) / 10 }, c.info);
      return last;
    } catch (e) {
      // 上下文丢失/纹理太大/编码失败都退回 2D；不能把错误当成 GPU 成功。
      return fallback2D(doc, img, box, opt.quality, t0);
    }
  }

  return {
    image,
    fallback: (data, options) => canvasFallback(doc, data, options),
    info,
    probe: info,
    last: () => last,
    // 兼容 host 的 health 检查：未 probe 也必须是 ok；GPU 失败只影响图像路径。
    health: () => ({ ok: true }),
  };
}
