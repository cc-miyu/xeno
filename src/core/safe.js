// 回调边界的统一收口。
//
// 这里原先只做一件事：把异常吞掉，不留痕迹。调用方从此以为自己的回调一定安全，
// 而失败在发生点就消失了——这正是"互相兜底"的总根。
//
// 现在的契约：
//   1. 边界仍然存在。回调异常不得反过来打断主流程，这是它存在的理由。
//   2. 但每一次吞都必须记账。环形缓冲可被查询、可被测试断言、可在设置页展示。
//   3. 缓冲是观测设施，不参与任何业务判断，也不改变返回值语义。
//
// 判定一个 catch 该不该在这里：如果调用方拿到 undefined 后无法区分"原本就没有"
// 和"取的时候失败了"，就不能走这里，必须在自己的位置返回结构化失败。

const CAP = 50;
const buf = [];

function nameOf(fn) {
  const n = typeof fn === "function" ? String(fn.name || "") : "";
  return n || "anonymous";
}

function record(kind, name, error) {
  const row = {
    kind,
    fn: name,
    message: String((error && error.message) || error || ""),
    at: Date.now()
  };
  buf.push(row);
  if (buf.length > CAP) buf.shift();
  return row;
}

// 回调边界：吞异常，但必须记账。
export function safeCall(fn, ...args) {
  if (typeof fn !== "function") {
    record("safeCall:not-function", "anonymous", new TypeError("callback is not a function"));
    return undefined;
  }
  try {
    return fn(...args);
  } catch (error) {
    record("safeCall", nameOf(fn), error);
    return undefined;
  }
}

// reader.cancel() 在不同浏览器/流实现上可能同步抛、返回 undefined 或返回 Promise。
// 三种形态在这里收口，调用方只关心"尽力关掉"，但关闭失败要留下名字。
export function cancelReader(reader) {
  if (!reader || typeof reader.cancel !== "function") return;
  try {
    const p = reader.cancel();
    if (p && typeof p.catch === "function") {
      p.catch((error) => record("cancelReader:promise", nameOf(reader.cancel), error));
    }
  } catch (error) {
    record("cancelReader", nameOf(reader.cancel), error);
  }
}

// 软失败：不打断流程，但需要留下痕迹（缓存读失败、目录探测失败、预热失败这类）。
// 它和 safeCall 的区别是：这里没有异常要吞，只是把"我尽力了但没成"记下来，
// 免得下游把"没拿到"当成"本来就没有"。
export function noteSoft(kind, message) {
  return record("soft", String(kind || ""), message);
}

// 观测出口：返回副本，调用方可读不可改内部缓冲。
export function safeErrors() {
  return buf.slice();
}

export function clearSafeErrors() {
  buf.length = 0;
}
