import { commandOf } from "./protocol.js";

// 高置信本地快路径：只认“说死了”的完整句式，任何不确定都返回空串交给模型。
// 这里不是要替代自然语言理解，而是把打开网址、读当前页、后退、开标签页这类
// 单动作从模型链路里摘出来；覆盖不够就回退，绝不猜。
const SITE_ALIASES = new Map([
  ["爱奇艺", "https://www.iqiyi.com/"],
  ["iqiyi", "https://www.iqiyi.com/"],
  ["哔哩哔哩", "https://www.bilibili.com/"],
  ["b站", "https://www.bilibili.com/"],
  ["bilibili", "https://www.bilibili.com/"],
  ["百度", "https://www.baidu.com/"],
  ["知乎", "https://www.zhihu.com/"],
  ["微博", "https://weibo.com/"],
  ["腾讯视频", "https://v.qq.com/"],
  ["优酷", "https://www.youku.com/"],
  ["抖音", "https://www.douyin.com/"],
  ["小红书", "https://www.xiaohongshu.com/"],
  ["淘宝", "https://www.taobao.com/"],
  ["京东", "https://www.jd.com/"],
]);

const OPEN = /^(?:帮我|请|麻烦)?\s*(?:打开|访问|open)\s*(.+?)\s*$/i;
const READ = /^(?:帮我|请|麻烦)?\s*(?:读一下|读一遍|读一读|读取|读|浏览)\s*(?:这(?:个)?|当前|本)\s*(?:一)?\s*(?:页|页面|标签页)(?:的)?(?:正文|内容)?\s*$/;
const BACK = /^(?:帮我|请|麻烦)?\s*(?:后退|回退|返回上一页|回到上一页)\s*$/;
const NEW_TAB = /^(?:帮我|请|麻烦)?\s*(?:(?:新开|新建|开)\s*(?:一个|个)?|打开\s*(?:(?:一个|个)\s*(?:新)?|新))\s*(?:标签页|标签|tab)\s*$/i;
// 只收“明确要搜网页”的说法。“查一下 / 查找”有歧义——用户往往是想查当前页
// 里的东西（订单、设置、列表），本地直接转成 web 搜索会把他送到搜索结果页，
// 还白烧一次页面动作。歧义说法交给模型，由它先 read 再决定。
const SEARCH = /^(?:search|搜索一下|搜索|搜一下)\s+(.+)$/i;

function cleanSentence(raw) {
  return String(raw || "").trim().replace(/[。！!？?]+$/u, "").trim();
}

function siteOf(raw) {
  const name = String(raw || "").replace(/(?:首页|官网|网站)$/u, "").trim().toLowerCase();
  return SITE_ALIASES.get(name) || "";
}

function urlOf(raw) {
  let text = String(raw || "").trim();
  // 网址后面常带中文句号；只剥句号，不剥 URL 自己的 ? 和 #。
  text = text.replace(/[。]+$/u, "").trim();
  if (!text || /\s/u.test(text)) return "";
  if (/^www\./i.test(text)) text = "https://" + text;
  try {
    const u = new URL(text);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch (e) {
    return "";
  }
}

export function fastCommandOf(text) {
  const s = cleanSentence(text);
  if (!s) return "";
  const open = OPEN.exec(s);
  if (open) {
    const target = open[1].trim();
    const url = urlOf(target);
    if (url) return "open " + url;
    const site = siteOf(target);
    if (site) return "open " + site;
    // 打开对象不是可确定的网址/站点：留给模型，别在这里猜。
  }
  if (READ.test(s)) return "read";
  if (BACK.test(s)) return "back";
  if (NEW_TAB.test(s)) return "tab new";
  const search = SEARCH.exec(s);
  if (search) return "search " + search[1].trim();
  return "";
}

// 命令入口只留这一个。显式 miyu 协议优先，其次说死的单动作，最后才是
// 调用方传进来的直接工具命令。三个策略仍各自保留，方便单测和回退，
// 但上层不再自己拼 `a || b || c`，避免入口顺序分叉。
export function resolveCommand(text, literal) {
  const line = commandOf(text);
  if (line) return line;
  const fastLine = fastCommandOf(text);
  if (fastLine) return fastLine;
  return typeof literal === "function" ? literal(text) : "";
}
