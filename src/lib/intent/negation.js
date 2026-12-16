// 只回答一件事：用户这句话里有没有“被否定的危险动作”。
// 以前这里是一整套子句作用域计算（差分数组 + 前缀和 + 三个 TypedArray），
// 为的是把“别把这个文件删除”和“删完别动”区分开。但输入只有几十个字，
// 扫描成本本来就是零；真要的是“别删”能拦住、而且不乱拦。
// 现在按标点切子句，只看危险词前面同一子句里的否定词，二十行封顶。
const NEG = /(不是让你|并没有让你|没必要|不必|不要|不用|无需|无须|毋须|不许|不得|不准|不能|禁止|严禁|休想|勿|莫|别|不)/;
const DANGER = /(删除|删掉|清空|发送|提交|购买|下单|支付|注销|撤销|覆盖|格式化)/g;
const CUT = /[，,。；;！!？?\n：:、…]/;

// 危险词前面同一子句里出现否定词，就算“用户不让我做这件事”。
// 否定词离太远（超过 16 字）不算，避免“别担心，帮我删除”这种隔句误判。
export function negatedDanger(text) {
  const s = String(text || "");
  let m;
  DANGER.lastIndex = 0;
  while ((m = DANGER.exec(s))) {
    let cut = -1;
    for (let i = m.index - 1; i >= 0; i -= 1) {
      if (CUT.test(s[i])) { cut = i; break; }
    }
    const seg = cut >= 0 ? s.slice(cut + 1, m.index) : s.slice(0, m.index);
    if (seg.length <= 16 && NEG.test(seg)) return m[1] || "删除";
  }
  return "";
}