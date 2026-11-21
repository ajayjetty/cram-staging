/**
 * A LISTING'S FIGURES KEPT AS TEXT BY THE READS OF 10-20, PUT IN THEIR TYPED COLUMNS (the owner's yes, 10-21, D6 and M14: the
 * reads of #433 and #434, before 6f359ea3d "numbers stay numbers" of 10-20 16:41, kept "Ceiling Height 24'" and "Docks 18 ext" as
 * text fields of his, and clearHeightFt and dockDoors stayed empty on every row; "Total Asking Rent $5,250 - 6,048/month" was kept
 * as text). Reads since then put a figure in its typed column, or keep it as written and name it.
 *
 * Which of his text fields goes to which typed column is given by the caller (the desk names it; no field's name is matched by
 * code): a listing fact in feet (a height), a count (doors), or his two money fields of a space's total rent a month (its
 * lowest and highest). A value moves only when its whole is one figure of that kind as printed (24', 11'8" as feet and inches,
 * 18 ext, $1,500/month, $5,250 - 6,048/month); any other is left as it is and named. A column that holds a value already keeps
 * it (rule 2). A value moved is taken off the text field through the store's clear: its old row is kept, marked not current, and
 * the change is on its line of the record of changes (rule 5).
 * extrasPlan reads and decides, writing nothing; applyExtras writes the plan it is given. Run by scripts/type-text-extras.ts.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { entityAttributeDefs, entityAttributeValues, listings } from "../../../drizzle/schema";
import { getDb } from "../../db";

/** Where a text field's values go: a listing fact in feet, a listing fact that is a count, or his two total rent money fields. */
export type ExtraTarget = { kind: "feet" | "count"; fact: string } | { kind: "monthly_total"; low: string; high: string };
export type ExtrasPlan = {
  moves: Array<{ listingId: number; field: string; asWritten: string; to: Record<string, number> }>;
  /** Values left as they are, each with why. */ left: Array<{ listingId: number; field: string; asWritten: string; why: string }>;
};

/** A height as printed, in feet: 24', 24 ft, 11'8", 11 ft 4 in. Null when its whole is not one. Pure. */
export function feetOf(v: string): number | null {
  // parse-only: a measurement's own notation, feet then inches ('/ft, "/in), the whole value
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:'|ft\.?|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|''|in\.?|inches))?\s*(?:clear)?\s*$/i.exec(v);
  if (!m) return null;
  return Math.round((Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0)) * 100) / 100;
}
/** A count as printed, one whole number with at most one word after it: 18, 18 ext. Null otherwise ("19 ext 1 int"). Pure. */
export function countOf(v: string): number | null {
  // parse-only: one whole figure and one word after it at most, the whole value
  const m = /^\s*(\d+)(?:\s+[a-z.]+)?\s*$/i.exec(v);
  return m ? Number(m[1]) : null;
}
/** A space's total rent a month as printed: $1,500/month, or $5,250 - 6,048/month. Null otherwise. Pure. */
export function monthlyTotalOf(v: string): { low: number; high: number } | null {
  // parse-only: dollars, an optional second end, and the printed "/month", the whole value
  const m = /^\s*\$\s?([\d,]+(?:\.\d+)?)(?:\s*-\s*\$?\s?([\d,]+(?:\.\d+)?))?\s*\/\s*(?:month|mo)\.?\s*$/i.exec(v);
  if (!m) return null;
  const n = (s: string) => Number(s.replace(/,/g, "")); // parse-only: a figure's thousands commas
  const low = n(m[1]), high = m[2] ? n(m[2]) : low;
  return high >= low ? { low, high } : null;
}

/** The plan: each value of these text fields of his listings that moves to its typed column, and each that does not. Read only. */
export async function extrasPlan(businessId: number, map: Record<string, ExtraTarget>): Promise<ExtrasPlan> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const plan: ExtrasPlan = { moves: [], left: [] };
  const keys = Object.keys(map);
  if (!keys.length) return plan;
  const current = await db.select({ listingId: entityAttributeValues.recordId, key: entityAttributeDefs.key, text: entityAttributeValues.valueText, number: entityAttributeValues.valueNumber })
    .from(entityAttributeValues).innerJoin(entityAttributeDefs, eq(entityAttributeDefs.id, entityAttributeValues.defId))
    .innerJoin(listings, eq(listings.id, entityAttributeValues.recordId))
    .where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.current, true), eq(entityAttributeDefs.entity, "market_listing"),
      isNull(entityAttributeDefs.retiredAt), isNull(listings.removedAt), eq(listings.businessId, businessId)));
  // parse-only: membership in the caller's typed list of field keys
  const ids = Array.from(new Set(current.filter((c) => keys.includes(c.key) && c.text != null).map((c) => c.listingId)));
  if (!ids.length) return plan;
  const facts = Array.from(new Set(Object.values(map).flatMap((t) => (t.kind === "monthly_total" ? [] : [t.fact]))));
  const L = listings as unknown as Record<string, never>;
  const rows = await db.select({ id: listings.id, ...Object.fromEntries(facts.map((f) => [f, L[f]])) } as never).from(listings)
    .where(and(eq(listings.businessId, businessId), inList(listings.id, ids))) as Array<Record<string, unknown>>;
  const factOf = new Map(rows.map((r) => [Number(r.id), r] as const));
  const custom = new Map<string, number>();
  for (const c of current) if (c.number != null) custom.set(`${c.listingId}|${c.key}`, Number(c.number));
  for (const c of current) {
    const t = map[c.key];
    if (!t || c.text == null) continue;
    const asWritten = String(c.text);
    const left = (why: string) => plan.left.push({ listingId: c.listingId, field: c.key, asWritten, why });
    if (t.kind === "monthly_total") {
      const v = monthlyTotalOf(asWritten);
      if (!v) { left("not one total a month as printed"); continue; }
      if (custom.has(`${c.listingId}|${t.low}`) || custom.has(`${c.listingId}|${t.high}`)) { left(`${t.low} holds a value already`); continue; }
      plan.moves.push({ listingId: c.listingId, field: c.key, asWritten, to: { [t.low]: v.low, [t.high]: v.high } });
      continue;
    }
    const v = t.kind === "feet" ? feetOf(asWritten) : countOf(asWritten);
    if (v == null) { left(t.kind === "feet" ? "not one height in feet as printed" : "not one count as printed"); continue; }
    if (factOf.get(c.listingId)?.[t.fact] != null) { left(`${t.fact} holds a value already`); continue; }
    plan.moves.push({ listingId: c.listingId, field: c.key, asWritten, to: { [t.fact]: v } });
  }
  return plan;
}

/** The plan, as lines. Pure. */
export function extrasPlanLines(p: ExtrasPlan): string[] {
  const by = (xs: Array<{ field: string }>) => Array.from(new Set(xs.map((x) => x.field))).map((f) => `${f} ${xs.filter((x) => x.field === f).length}`).join(", ");
  return [
    `${p.moves.length} values to move to their typed columns (${by(p.moves) || "none"}):`,
    ...p.moves.map((m) => `  #${m.listingId} ${m.field} "${m.asWritten}" -> ${Object.entries(m.to).map(([k, v]) => `${k} ${v}`).join(", ")}`),
    `${p.left.length} values left as they are (${by(p.left) || "none"}):`,
    ...p.left.map((l) => `  #${l.listingId} ${l.field} "${l.asWritten}": ${l.why}`),
  ];
}

/** The plan, written in one transaction, each move on its line of the record of changes. Throws a refusal. */
export async function applyExtras(businessId: number, p: ExtrasPlan, map: Record<string, ExtraTarget>): Promise<number> {
  if (!p.moves.length) return 0;
  const { MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  return inOneTransaction(businessId, async () => {
    for (const m of p.moves) {
      const t = map[m.field];
      const patch: Record<string, unknown> = t.kind === "monthly_total"
        ? { custom: Object.fromEntries(Object.entries(m.to).map(([k, v]) => [k, { value: v }])) }
        : m.to;
      const w = await MARKET_LISTING_STORE.update(businessId, m.listingId, patch, { domain: true, op: "typed_extra", said: `${m.field} "${m.asWritten}" as its typed value`, clear: [m.field] });
      if (!w.ok) throw new RefusedWrite(`listing #${m.listingId}'s ${m.field} was not moved: ${w.refused}`);
    }
    return p.moves.length;
  });
}
