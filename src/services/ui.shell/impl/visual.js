/* ui.shell/impl/visual.js — 消息身份、时间和复制。
 * 纯 DOM 小件，不碰网络、不碰调度；只负责让消息有“谁在说、什么时候说的”。
 */
const FACE = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="3.4"/><path d="M5 19.6c1.1-3.3 3.6-5 7-5s5.9 1.7 7 5"/></svg>';

// 用户头像用本地包内资源，24px 显示；文件由 tools/build.mjs 拷进 dist/assets。
// alt 留空：同一行的用户气泡已经表达了作者，头像只做身份视觉，不重复朗读。
const USER = '<img src="assets/avatar-qq.png" alt="" draggable="false" decoding="async">';

const nowText = () => {
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit", minute: "2-digit", hour12: false,
    }).format(new Date());
  } catch (e) {
    return "";
  }
};

export function aiHead() {
  const el = document.createElement("div");
  el.className = "who";
  el.innerHTML = '<span class="avatar ai">' + FACE + '</span><b>Xeno</b><span class="time"></span><span class="state">正在思考…</span>';
  el.querySelector(".time").textContent = nowText();
  return { el, state: el.querySelector(".state") };
}

export function meAvatar() {
  const el = document.createElement("span");
  el.className = "avatar me";
  el.innerHTML = USER;
  return el;
}

export function sentLine() {
  const el = document.createElement("div");
  el.className = "stamp right";
  const time = nowText();
  el.textContent = time ? time + " · 已发送" : "已发送";
  return el;
}

function copyText(text) {
  const value = String(text || "");
  if (!value) return Promise.resolve(false);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(value).then(() => true).catch((e) => {
      /* 权限被拒时退回 execCommand，不能把整段文本丢给用户手抄 */
      return fallbackCopy(value);
    });
  }
  return Promise.resolve(fallbackCopy(value));
}

export function copyButton(label, text, done) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "act";
  el.textContent = label;
  el.addEventListener("click", async () => {
    const ok = await copyText(typeof text === "function" ? text() : text);
    if (typeof done === "function") done(ok);
  });
  return el;
}

function fallbackCopy(value) {
  const ta = document.createElement("textarea");
  ta.value = value;
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  ta.style.top = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}
