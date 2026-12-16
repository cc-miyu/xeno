import { truncate } from "../../../lib/index.js";

// 可见性判断只留一份：read / query / diff 都走这里。
// 老浏览器没有 checkVisibility 时，沿父链看 display/visibility/opacity，
// 不能只看元素自己，否则 display:none 的容器里的文字仍会被当成可见。
// seen 是同一轮 renumber/read 内共享的“无盒可见性”缓存：同一祖先链
// 不再为每个按钮/链接重复 getComputedStyle。跨轮 DOM 可能变，不能复用到下一轮。
const CHECK_VISIBILITY = { checkOpacity: true, checkVisibilityCSS: true };

// 可见不等于可操作：disabled 控件的 el.click() 是规范级 no-op，inert 子树不接事件。
// 这一层单独成立：read 要能列出禁用控件（带标注），动作层才需要拦住它。
export function isActionable(el) {
  return !(el.disabled || el.getAttribute("aria-disabled") === "true" || el.closest("[inert]"));
}

export function isShown(el, needBox = true, seen) {
  if (!el || !el.isConnected) return false;
  // 文字节点没有自己的 CSS；能走到它就说明父元素已经过可见性检查。
  // 这里只保留连接性判断，省掉每条标签里的 defaultView/options 分配。
  if (el.nodeType === 3) return true;

  const cache = seen && typeof seen.has === "function" ? seen : null;
  let visible = true;
  if (cache && cache.has(el)) {
    visible = cache.get(el);
  } else {
    const view = (el.ownerDocument && el.ownerDocument.defaultView) || null;
    const checkedByApi = typeof el.checkVisibility === "function";
    if (checkedByApi) {
      visible = el.checkVisibility(CHECK_VISIBILITY);
    } else if (view) {
      const chain = [];
      let n = el;
      while (n && n.nodeType === 1) {
        if (cache && cache.has(n)) { visible = cache.get(n); break; }
        chain.push(n);
        const cs = view.getComputedStyle(n);
        if (!cs || cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse"
          || Number(cs.opacity) === 0) { visible = false; break; }
        n = n.parentElement;
      }
      if (cache) for (const node of chain) cache.set(node, visible);
    }
    if (cache) cache.set(el, visible);
  }
  if (!visible) return false;
  if (!needBox) return true;
  const r = el.getBoundingClientRect();
  return r.width >= 2 && r.height >= 2;
}


// 是不是可编辑主机（contenteditable 宿主本身）：只认属性。
// isContentEditable 对宿主内部段落也为 true，拿它做候选会把一个编辑框数成好几个
// （豆包真机 35/36 两个 editbox）；jsdom 没有 isContentEditable，也只认属性。
export function isEditHost(el) {
  return !!el && (el.getAttribute("contenteditable") ?? "false") !== "false";
}

// 可编辑区域（含宿主内部段落）：焦点、粘贴、赋值落在这里才算落在框里。
export function isEditable(el) {
  return !!el && (el.isContentEditable === true || isEditHost(el));
}

// 不可渲染的标签：read 摘正文、diff 摘变化文字共用这一份（localName 小写口径）。
export const NON_RENDERED = new Set(["script", "style", "noscript", "template", "meta", "link", "title"]);

// 敏感字段只有一个判据：query 的输入列表/属性掩码、read 的 HTML 序列化都走这里。
export function isSecretField(el) {
  const type = String(el.type || "").toLowerCase();
  const name = [el.name, el.id, el.getAttribute("autocomplete")].join(" ");
  return type === "password" || type === "hidden"
    || /pass|pwd|secret|token|key|auth|credential|cookie|session|api|otp|card|cvv|iban|account/i.test(name);
}

// 取“真正看得见”的文字：隐藏子节点里的字不能混进按钮/链接标签。
// 只遍历文字节点，不碰 value；密码框的值永远不在这里出现。
function visibleText(el, seen) {
  const out = [];
  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === 3) { out.push(node.nodeValue || ""); return; }
    if (node.nodeType !== 1 || NON_RENDERED.has(node.localName) || !isShown(node, false, seen)) return;
    for (let child = node.firstChild; child; child = child.nextSibling) walk(child);
  };
  walk(el);
  return out.join("").replace(/\s+/g, " ").trim();
}

// 序列化 HTML 时也要做字段级掩码：显式要整段 HTML 不等于可以带走密码值。
// 每个元素的值存在不同位置，改错位置的“掩码”只是看上去掩了：
//   input → value 属性；textarea → textContent；select → option[selected]。
export function safeHtml(root) {
  const clone = root.cloneNode(true);
  const nodes = clone.querySelectorAll ? Array.from(clone.querySelectorAll("input,textarea,select")) : [];
  for (const el of nodes) {
    const tag = String(el.localName || "").toLowerCase();
    if (!isSecretField(el)) continue;
    if (tag === "textarea") {
      // textarea 没有 value 属性：它的值序列化自 textContent。
      el.textContent = "••••";
      el.removeAttribute("value");
    } else if (tag === "select") {
      // option 的 value 和 selected 是两条独立泄露面：值本身也要抹。
      el.innerHTML = "••••";
    } else {
      if (typeof el.value === "string") el.value = "••••";
      el.setAttribute("value", "••••");
    }
  }
  return clone.outerHTML || "";
}

// 名字按 W3C accname 的步骤算，顺序对齐 dom-accessibility-api 0.7.0 的实现：
//   2B aria-labelledby → 被引用元素的结果，空格拼接
//   2C aria-label      → trim 后非空才用
//   2D 原生替代名      → label[for] / 包裹 label / img[alt] / input[value]
//   2E 子树内容        → 可见文字
//   2F title           → 最后兜底
// 两处有意偏离规范，理由写在下面各自的位置。
const normName = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const cutName = (v) => {
  const s = normName(v);
  return s.length > 60 ? s.slice(0, 60) : s;
};

// 2B：aria-labelledby 是 IDREF 列表，可以跨元素取名字。
// 规范用 consultedNodes 集合防止自引用（<input aria-labelledby="自己">）无限递归；
// 这里只降一层，用「目标自身的 aria-label 优先于它的可见文字」来收口，不需要集合。
function byLabelledBy(el, seen) {
  const ref = el.getAttribute("aria-labelledby");
  if (!ref) return "";
  const doc = el.ownerDocument;
  if (!doc || typeof doc.getElementById !== "function") return "";
  const out = [];
  for (const id of String(ref).split(/\s+/)) {
    if (!id) continue;
    const target = doc.getElementById(id);
    if (!target || target === el) continue;
    const t = normName(target.getAttribute("aria-label")) || visibleText(target, seen);
    if (t) out.push(t);
  }
  return out.join(" ");
}

// 2D：原生宿主语言的替代名。img/area 取 alt；表单控件取 label[for] 或包裹的 label。
function byNativeLabel(el, seen) {
  const tag = String(el.localName || "").toLowerCase();
  if (tag === "img" || tag === "area") return normName(el.getAttribute("alt"));
  const doc = el.ownerDocument;
  const id = el.getAttribute("id");
  if (doc && id) {
    let lab = null;
    try {
      lab = doc.querySelector('label[for="' + String(id).replace(/"/g, '\\"') + '"]');
    } catch (e) {
      lab = null;
    }
    if (lab) {
      const t = visibleText(lab, seen);
      if (t) return t;
    }
  }
  const wrap = el.closest ? el.closest("label") : null;
  if (wrap) {
    const t = visibleText(wrap, seen);
    if (t) return t;
  }
  // 只有按钮类 input 的 value 才是可访问名；普通输入框里是用户输入的内容，
  // 敏感框里更是凭据，都不能当名字读出来。
  if (tag === "input" && !isSecretField(el)) {
    const ty = String(el.type || "text").toLowerCase();
    if (ty === "submit" || ty === "button" || ty === "reset") return normName(el.value);
  }
  return "";
}

export function labelOf(el, seen) {
  if (!el || el.nodeType !== 1) return "";
  // 偏离规范 2A：规范说隐藏元素没有名字。我们靠名字诊断「有元素叫 X 但不可见」，
  // 若按规范返回空，那条报错就永远触发不了。所以这里不判隐藏。
  const by = byLabelledBy(el, seen);
  if (by) return cutName(by);
  const aria = normName(el.getAttribute("aria-label"));
  if (aria) return cutName(aria);
  const native = byNativeLabel(el, seen);
  if (native) return cutName(native);
  // 敏感框的“内容”就是它的值（textarea 的 textContent 也一样），不能当名字读。
  const secret = isSecretField(el);
  const content = secret ? "" : visibleText(el, seen);
  if (content) return cutName(content);
  const title = normName(el.getAttribute("title"));
  if (title) return cutName(title);
  // 偏离规范：placeholder 不在 accname 里（属于 HTML 的提示机制），
  // 但搜索框常常只有它，走完 2F 仍为空时兜底用。
  const ph = normName(el.getAttribute("placeholder") || el.getAttribute("data-placeholder"));
  if (ph) return cutName(ph);
  // 敏感框最多给固定标签，绝不回退到 el.value。
  if (secret) return String(el.type || "").toLowerCase() === "password" ? "密码框" : "敏感输入框";
  return cutName(el.name);
}

// innerText 的“空字符串”是有效结果：body 里只有 display:none 的内容时，
// 可见正文就是空。不能再用 || 回退到 textContent，否则会把隐藏文字漏给模型。
export function makeBodyText(d) {
  return () => {
    if (!d || !d.body) return "";
    const visible = d.body.innerText;
    const raw = typeof visible === "string" ? visible : String(d.body.textContent || "");
    return raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  };
}

// 读页面是纯投影：不持有编号状态，只把 renumber 的结果和正文按预算裁好。
export function makeRead({ d, w, renumber, bodyText, pageInfo }) {
  return function read(args) {
    const lines = renumber();
    const cap = Number(args.max_chars) > 0 ? Number(args.max_chars) : 2500;
    const from = Number(args.cursor) > 0 ? Number(args.cursor) : 0;
    const els = lines.join("\n");
    const head = "【页面】" + d.title + " · " + w.location.href + "\n【可操作元素】\n" + (els || "（这一页没有可点的东西）") + "\n";
    // --compact：只回页面身份 + 可操作元素，不把整页正文塞进上下文。
    // 需要正文时再单独 read --max-chars N。
    if (args.compact) {
      // 续读 cursor 对 compact 同样生效；以前固定传 0，回执里却给 cursor，
      // 模型照着回执再读一次只会从头再来。
      const got = truncate(head.trimEnd(), cap, from);
      return {
        text: got.text,
        hasMore: got.hasMore,
        cursor: got.hasMore ? got.cursor : 0,
        meta: { ...pageInfo(), elements: lines.length, total: got.total, compact: true },
      };
    }
    const got = truncate(bodyText(), cap, from);
    return {
      text: head + "【正文】\n" + (got.text || "（空白页）"),
      hasMore: got.hasMore,
      cursor: got.hasMore ? got.cursor : from + (got.text || "").length,
      meta: { ...pageInfo(), elements: lines.length, total: got.total },
    };
  };
}

export function makeCandidates(renumber) {
  return function candidates() {
    const lines = renumber(12);
    return lines.length ? "当前可点：" + lines.join("；") : "当前没有可点元素";
  };
}
