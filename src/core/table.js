// 字典表：键是外部输入时，绝不能用对象字面量。
//
// 这一条是被四个真 bug 换来的。对象字面量（以及 Object.fromEntries 的结果）
// 都挂在 Object.prototype 上，于是 `TABLE[key]` 对 "constructor"、"toString"、
// "valueOf"、"__proto__" 这些名字会取到函数，而不是 undefined。
// 后果不是报错，是**静默 fail-open**：
//   · 页面层收到 op:"toString"，回了 {ok:true, data:{text:"[object Undefined]"}}
//     —— 模型把假文本当页面内容；
//   · 命令层收到 /constructor，把它当合法命令，name 拿到 Object 构造函数；
//   · 错误码表收到 code:"constructor"，present 出来 title/tip 都是 undefined。
//
// 修法不是在每个取值点加判断（那要记住每次都加），是把表本身建成没有原型的字典：
// 取不到就是 undefined，上层既有的 `if (!fn)` 立刻变成 fail-closed。
export const dict = (obj) => Object.assign(Object.create(null), obj);
export const dictOf = (pairs) => Object.assign(Object.create(null), Object.fromEntries(pairs || []));
