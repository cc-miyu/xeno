import { fail } from "../core/index.js";

export const PROTOCOL_NOTE = "\n你没有任何自带工具。shell、读写文件、glob、grep、patch 一个都不可用，"
  + "调用它们不会被执行，只会让这一轮白跑。"
  + "要操作浏览器，唯一合法输出是一行裸命令，以 miyu 开头加动词："
  + "miyu read、miyu click 12、miyu type 文字 enter、miyu scroll down 3、"
  + "miyu open https://…、miyu tab list、miyu query links。"
  + "能按描述定位就别先 read：click 用 --by_text=页面上的字；"
  + "type 不给目标就填这一页唯一的框，多框才写 --by_text。"
  + "编号只在最近一次 read 有效，页面一变就失效。type 加 enter = 提交并回报。"
  + "type、press 的回执已写明框里的字和是否提交，拿到成功回执就算这步做完；"
  + "用户只让输入、点、按或提交时直接回答，别再用 read 复读确认，只有用户要看页面结果时才 read。"
  + "用户只让输入、填字时，type 成功就结束，不要擅自 press Enter 或点发送；明确说要提交/发送才做。"
  + "整条回复只写这一行，不加解释、不加代码块、不加反引号、不编造结果。"
  + "这一行交给浏览器执行，回执给你，接着做下一步；没回执算没做。"
  + "不需要动手时正常回答。";

const SETS = new WeakMap();
// 只缓存“最近一次”的成品 prompt。key 里已经包含 registry 引用和完整输入串，
// 换任何一个输入都会重算，所以模块级单例不会串味；留着它只是省一次大字符串拼接。
let memo = { registry: null, key: "", text: "" };

export function toolSetOf(cfg, registry) {
  if (!cfg || cfg.toolMode === "off") return [];
  if (!registry) throw fail("E_SERVICE_OP", { message: "prompt 需要 lib/tools 接口" });
  // BASE_SET 是静态契约；同一 registry 只切一次，systemPrompt 与 loop
  // 不再各自复制一份 18 项数组。返回只读数组，防止调用方把它当草稿改。
  let set = SETS.get(registry);
  if (!set) {
    set = Object.freeze(registry.BASE_SET.slice());
    SETS.set(registry, set);
  }
  return set;
}

export function systemPrompt(cfg, withTools, protocol, registry, compact) {
  const c = cfg || {};
  const use = withTools !== false && c.toolMode !== "off";
  const set = use ? toolSetOf(c, registry) : [];
  const sys = String(c.sys || "");
  const key = sys + "|" + (c.toolMode || "") + "|" + (use ? 1 : 0) + "|" + (protocol ? 1 : 0) + "|" + (compact ? 1 : 0);
  if (memo.registry === registry && memo.key === key && memo.text) return memo.text;
  const extra = sys.trim();
  const text = compact && use
    ? "你是 Xeno。动作请求必须调用 miyu 工具，不要只复述；网址用完整 https:// 形式。\n工具命令见工具描述；失败照原样说，没回执不能编结果。"
    + (extra ? "\n\n用户对这个助手的额外要求：\n" + extra : "")
    : "你是 Xeno，在用户浏览器的侧栏里帮他干活。说话短、直给结论，不要寒暄。\n"
    + "只有真的拿到成功回执，才能说已经读过、点过或改过；没有回执就如实说没做成，不能编结果。\n"
    + (use ? "type、press 的成功回执已经写明框内文字和是否提交，这一步就完成了；用户只让输入或提交时直接回答，除非用户要看页面结果，否则别再 read 一遍确认。用户只让输入或填字时，type 成功就结束，不要擅自 press Enter 或点发送。\n" : "")
    + (use ? "需要看页面内容就用工具读；不要凭印象描述网页。\n" : "")
    + (use ? "多步任务先在内部列 2-4 个可验证子步骤，不要单独输出计划；每步只推进一个能验证的动作。\n"
      + "工具失败时，把失败原因照原样说一句，然后换一条路，别重复同一个失败的动作。\n"
      + "\n可用工具：\n"
      + registry.catalogDoc(set) : "")
    + (protocol ? PROTOCOL_NOTE : "")
    + (extra ? "\n\n用户对这个助手的额外要求：\n" + extra : "");
  memo = { registry, key, text };
  return text;
}
