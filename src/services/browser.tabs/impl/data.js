import { fail } from "../../../core/index.js";

// 下载 / 历史 / 书签是三类不同资源：权限、id 语义、失败话术都不同。
// 一个函数只回答一个问题：取哪个资源、这个资源下做哪个动作。

const need = (b, what) => { if (!b[what]) throw fail("E_TOOL_FAIL", { message: "没有 " + what + " 权限" }); };
const noSuch = (a) => fail("E_TOOL_ARGS", { message: "不认识的数据动作：" + a.kind + "/" + a.action });

function dlList(b, a, limit) {
  const q = { limit, orderBy: ["-startTime"] };
  // downloads.search 的 query 是文件名/URL 子串；不传就等于把用户的
  // “搜索下载里的 xx”静默降级成“列出全部”，是幽灵成功。
  if (a.query) q.query = String(a.query);
  return b.downloads.search(q).then((rows) => rows.slice(0, limit)
    .map((d) => "[" + d.id + "] " + d.filename + " · " + (d.state || "") + (d.error ? " · " + d.error : "")).join("\n") || "（没有下载）");
}

async function dlStart(b, a) {
  if (!a.url) throw fail("E_TOOL_ARGS", { message: "downloads start 需要 url" });
  const id = await b.downloads.download({ url: a.url });
  return { text: "开始下载 [" + id + "]", meta: { downloadId: id } };
}

// cancel / open 对不存在或已结束的下载会抛原生 Error（不是 MiyuError），
// 落进 coerce 就变成「服务内部出错」，用户完全不知道是 id 不对。
async function dlTouch(b, a) {
  if (!a.id) throw fail("E_TOOL_ARGS", { message: "downloads " + a.action + " 需要 id" });
  const id = Number(a.id);
  if (!Number.isFinite(id)) throw fail("E_TOOL_ARGS", { message: "downloads id 不是数字：" + a.id });
  if (a.action === "erase") { await b.downloads.erase({ id }); return "从列表删了 [" + id + "]"; }
  try {
    if (a.action === "cancel") { await b.downloads.cancel(id); return "取消了 [" + id + "]"; }
    await b.downloads.open(id);
    return "打开了 [" + id + "]";
  } catch (e) {
    throw fail("E_TOOL_FAIL", { message: "下载 [" + id + "] " + a.action + " 不了：可能已经结束或不存在", cause: e });
  }
}

const DL = { list: dlList, search: dlList, start: dlStart, cancel: dlTouch, erase: dlTouch, open: dlTouch };

function hsList(b, a, limit) {
  return b.history.search({ text: a.query || "", maxResults: limit, startTime: 0 })
    .then((rows) => rows.slice(0, limit).map((h) => "[" + h.id + "] " + (h.title || "(无标题)") + " · " + h.url).join("\n") || "（没有历史）");
}

async function hsRemove(b, a) {
  // 直接给 url 就不查表：历史可能上万条，按 id 反查只能扫最近一段。
  if (a.url) {
    await b.history.deleteUrl({ url: String(a.url) });
    return "删了历史 " + a.url + "（该 URL 的全部访问记录）";
  }
  if (!a.id) throw fail("E_TOOL_ARGS", { message: "history remove 需要 id 或 url" });
  // Firefox 的 history 没有「按 id 取一条」，只能搜。这里只扫最近 1000 条：
  // 找不到时必须说清范围，否则用户会以为“这条历史不存在”，而它只是更早。
  const cap = 1000;
  const rows = await b.history.search({ text: "", maxResults: cap, startTime: 0 });
  const hit = rows.find((h) => String(h.id) === String(a.id));
  if (!hit) throw fail("E_TOOL_FAIL", { message: "最近 " + cap + " 条历史里没有 id=" + a.id + "；更早的请直接给 url 删" });
  await b.history.deleteUrl({ url: hit.url });
  return "删了历史 [" + a.id + "]（该 URL 的全部访问记录）";
}

async function hsClear(b) { await b.history.deleteAll(); return "清空了历史"; }

const HS = { search: hsList, list: hsList, remove: hsRemove, clear: hsClear };

function bmWalk(tree) {
  const out = [];
  const walk = (nodes) => {
    for (const n of nodes || []) { if (n.url) out.push(n); if (n.children) walk(n.children); }
  };
  walk(tree);
  return out;
}

async function bmList(b, a, limit) {
  const rows = a.query ? await b.bookmarks.search(a.query) : await b.bookmarks.getTree().then(bmWalk);
  return rows.slice(0, limit).map((x) => "[" + x.id + "] " + (x.title || "") + " · " + (x.url || "")).join("\n") || "（没有书签）";
}

async function bmAdd(b, a) {
  if (!a.url) throw fail("E_TOOL_ARGS", { message: "bookmarks add 需要 url" });
  const x = await b.bookmarks.create({ title: a.title || a.url, url: a.url });
  return { text: "加了书签 [" + x.id + "]", meta: { bookmarkId: x.id } };
}

async function bmRemove(b, a) {
  if (!a.id) throw fail("E_TOOL_ARGS", { message: "bookmarks remove 需要 id" });
  await b.bookmarks.remove(a.id);
  return "删了书签 [" + a.id + "]";
}

const BM = { list: bmList, search: bmList, add: bmAdd, remove: bmRemove };
const KINDS = { downloads: DL, history: HS, bookmarks: BM };

export function createData(b) {
  return async function data(args) {
    const a = args || {};
    const limit = Math.max(1, Math.min(100, Number(a.limit) || 20));
    const ops = KINDS[a.kind];
    const fn = ops && ops[a.action];
    if (!fn) throw noSuch(a);
    need(b, a.kind);
    return fn(b, a, limit);
  };
}
