/**
 * A LIST CLAUDE SENT, IN WHATEVER SHAPE IT ARRIVED (his live runs, 10-05).
 * Live Claude sent '["30057", "30063"]' and '["an item"]': one string holding a JSON array. Split
 * on commas, that gave '["30057"' and nothing matched. Every tool that takes a list reads it here:
 * an array as it is, the text of a JSON array as the array it holds, any other text as one item.
 * The shape of what was sent, never what its words mean.
 */

/** The array a JSON-array text holds; null when the text is not one. Pure. */
export function jsonList(v: unknown): unknown[] | null {
  if (typeof v !== "string" || !v.trim().startsWith("[")) return null;
  try { const p = JSON.parse(v); return Array.isArray(p) ? p : null; } catch { return null; }
}

/** The items of a list argument, trimmed, empty ones left out. Pure. */
export function listArg(v: unknown): string[] {
  const items = Array.isArray(v) ? v : jsonList(v) ?? (typeof v === "string" || typeof v === "number" ? [v] : []);
  return items.map((x) => String(x ?? "").trim()).filter(Boolean);
}
