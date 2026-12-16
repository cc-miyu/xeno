export function shapeOut(got, args) {
  let text = "";
  let hasMore = false;
  let cursor = Number(got && got.cursor) || 0;
  const meta = (got && typeof got === "object" && got.meta) || null;
  if (typeof got === "string") {
    text = got;
  } else {
    const g = got && typeof got === "object" ? got : {};
    text = String(g.text == null ? "" : g.text);
    hasMore = !!g.hasMore;
    if (g.cursor != null) cursor = Number(g.cursor) || 0;
  }
  const cap = Number(args && args.max_chars) || 0;
  const fromDoer = got && typeof got === "object" && (got.hasMore || got.cursor != null);
  if (cap > 0 && text.length > cap && !fromDoer) {
    text = text.slice(0, cap);
    hasMore = true;
    cursor = cap;
  }
  return { text, hasMore, cursor, meta };
}
