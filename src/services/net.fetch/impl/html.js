// HTML/RSS 只做正文和链接提取，不碰网络。
const BLOCK = new Set("p div li tr h1 h2 h3 h4 h5 h6 section article br".split(" "));
const SKIP = new Set("script style noscript svg head iframe".split(" "));
// 单遍完成实体还原、空白折叠与 trim：旧实现连续跑五条正则，整段正文被反复
// 复制；长网页上这一步比标签扫描还贵。状态顺序必须保持和旧链一致：
// 空格先于换行则丢掉（" \n" → "\n"），换行后的空格保留（"\n " 不动）。
function cleanText(s) {
  let out = "";
  let i = 0;
  const n = s.length;
  let space = false;
  let nl = 0;
  const flushTail = () => {
    if (nl) { out += nl >= 2 ? "\n\n" : "\n"; nl = 0; }
    if (space) { out += " "; space = false; }
  };
  while (i < n) {
    const c = s.charCodeAt(i);
    if (c === 38) {
      let hit = "";
      let len = 0;
      if (s.startsWith("nbsp;", i + 1)) { space = true; i += 6; continue; }
      if (s.startsWith("lt;", i + 1)) { hit = "<"; len = 4; }
      else if (s.startsWith("gt;", i + 1)) { hit = ">"; len = 4; }
      else if (s.startsWith("quot;", i + 1)) { hit = '"'; len = 6; }
      else if (s.startsWith("#39;", i + 1)) { hit = "'"; len = 5; }
      else if (s.startsWith("amp;", i + 1)) { hit = "&"; len = 5; }
      if (hit) {
        if (nl || space) flushTail();
        out += hit;
        i += len;
        continue;
      }
    }
    if (c === 32 || c === 9) { space = true; i += 1; continue; }
    if (c === 10) { space = false; nl += 1; i += 1; continue; }
    if (nl || space) flushTail();
    let j = i + 1;
    while (j < n) {
      const d = s.charCodeAt(j);
      if (d === 38 || d === 32 || d === 9 || d === 10) break;
      j += 1;
    }
    out += s.slice(i, j);
    i = j;
  }
  if (nl || space) flushTail();
  return out.trim();
}

function tagEnd(s, from) {
  let quote = 0;
  for (let i = from; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    if (quote) {
      if (ch === quote) quote = 0;
      continue;
    }
    if (ch === 34 || ch === 39) { quote = ch; continue; }
    if (ch === 62) return i;
  }
  return -1;
}

function tagName(s, from, end) {
  let i = from;
  let upper = false;
  while (i < end) {
    const ch = s.charCodeAt(i);
    if (ch <= 32 || ch === 47 || ch === 62) break;
    // 非 ASCII 标签名直接走 toLowerCase，避免漏掉 Unicode 大写（如 Ä）。
    if ((ch >= 65 && ch <= 90) || ch > 127) upper = true;
    i += 1;
  }
  const name = s.slice(from, i);
  return upper ? name.toLowerCase() : name;
}

function isTagStart(s, at) {
  const c = s.charCodeAt(at + 1);
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 47 || c === 33 || c === 63;
}

// 单遍扫描替代六条链式正则。旧实现对每个标签都整串重扫一遍，
// 长网页上 CPU 会按标签数×正文长度增长；这里只前进不回退。
// 两种游标状态各一个函数：跳过区（script/style）与标签区；主循环只负责推进。

// 跳过区：script/style 之类，内部文字一律不产出。
function skipStep(s, st) {
  const lt = s.indexOf("<", st.i);
  if (lt < 0) return false;
  if (s.charCodeAt(lt + 1) === 33 && s.charCodeAt(lt + 2) === 45 && s.charCodeAt(lt + 3) === 45) {
    const end = s.indexOf("-->", lt + 4);
    st.i = end < 0 ? s.length : end + 3;
    return true;
  }
  if (!isTagStart(s, lt)) { st.i = lt + 1; return true; }
  const closing = s.charCodeAt(lt + 1) === 47;
  const from = closing ? lt + 2 : lt + 1;
  const end = tagEnd(s, from);
  if (end < 0) return false;
  const name = tagName(s, from, end);
  if (closing) {
    if (name === st.skip) {
      st.depth -= 1;
      if (st.depth <= 0) { st.skip = ""; st.depth = 0; }
    }
  } else if (name === st.skip) {
    let tail = end - 1;
    while (tail >= from && s.charCodeAt(tail) <= 32) tail -= 1;
    if (s.charCodeAt(tail) !== 47) st.depth += 1;
  }
  st.i = end + 1;
  return true;
}

// 标签区：正文照抄，标签按块级/行内换行，遇到 SKIP 标签切到跳过区。
function tagStep(s, st) {
  const lt = s.indexOf("<", st.i);
  if (lt < 0) { st.parts.push(s.slice(st.i)); return false; }
  if (lt > st.i) st.parts.push(s.slice(st.i, lt));

  const next = s.charCodeAt(lt + 1);
  if (next === 33 && s.charCodeAt(lt + 2) === 45 && s.charCodeAt(lt + 3) === 45) {
    const end = s.indexOf("-->", lt + 4);
    st.i = end < 0 ? s.length : end + 3;
    st.parts.push(" ");
    return true;
  }
  if (!isTagStart(s, lt)) {
    // 正文里的 “a < b” 不是标签；不能把后面的字一起吞掉。
    st.parts.push("<");
    st.i = lt + 1;
    return true;
  }
  if (next === 33 || next === 63) {
    const end = tagEnd(s, lt + 1);
    st.i = end < 0 ? s.length : end + 1;
    return true;
  }

  const end = tagEnd(s, lt + 1);
  if (end < 0) { st.parts.push(s.slice(lt)); return false; }
  const closing = next === 47;
  const from = closing ? lt + 2 : lt + 1;
  const name = tagName(s, from, end);
  let tail = end - 1;
  while (tail >= from && s.charCodeAt(tail) <= 32) tail -= 1;
  const self = s.charCodeAt(tail) === 47;
  if (!closing && SKIP.has(name) && !self) {
    st.skip = name;
    st.depth = 1;
  } else if (BLOCK.has(name)) {
    st.parts.push("\n");
  } else {
    st.parts.push(" ");
  }
  st.i = end + 1;
  return true;
}

export function textFromHtml(html) {
  const s = String(html || "");
  // 纯文本/表格结果没有标签时不必进扫描循环；空白与实体的收口仍是同一套。
  if (s.indexOf("<") < 0) return cleanText(s);
  const st = { i: 0, skip: "", depth: 0, parts: [] };
  while (st.i < s.length) {
    const more = st.skip ? skipStep(s, st) : tagStep(s, st);
    if (!more) break;
  }
  return cleanText(st.parts.join(""));
}

export function linksFromHtml(html) {
  const out = [];
  const re = /<a\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || ""))) && out.length < 8) {
    const attrs = m[1] || "";
    // 不只认 DDG 的 result__a：Bing/其他模板的 class 名不同，认太死会静默返回空。
    if (!/(result__a|result__title|result-link|b_algo|b_title)/.test(attrs)) continue;
    const href = (/href="([^"]*)"/i.exec(attrs) || [])[1] || "";
    if (!href) continue;
    let u = href;
    if (href.includes("uddg=")) {
      const raw = href.split("uddg=")[1];
      const enc = raw == null ? "" : raw.split("&")[0];
      try { u = decodeURIComponent(enc); } catch (e) { u = enc; }
    }
    const title = textFromHtml(m[2]).replace(/\s+/g, " ").trim();
    if (!title) continue;
    out.push("- " + title + "\n  " + u);
  }
  return out;
}

// Bing 的 RSS 输出比 HTML 稳，正文小，不用解析整页 DOM。
export function rssLinks(xml) {
  const out = [];
  const decoded = (s) => String(s || "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&").trim();
  const re = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = re.exec(String(xml || ""))) && out.length < 8) {
    const block = m[1] || "";
    const title = decoded((/<title>([\s\S]*?)<\/title>/i.exec(block) || [])[1]);
    const link = decoded((/<link>([\s\S]*?)<\/link>/i.exec(block) || [])[1]);
    if (!title || !/^https?:\/\//i.test(link)) continue;
    out.push("- " + title + "\n  " + link);
  }
  return out;
}

