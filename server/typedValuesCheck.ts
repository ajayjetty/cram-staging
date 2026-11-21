/**
 * A FIGURE, A SIZE, MONEY, A DAY OR A UNIT KEPT AS WORDS, FOUND (the owner's yes, 10-21, check B: "it fails on any
 * entityAttributeValues row, or typed-entity column, whose value is a number, size, money, date or unit saved as text").
 * Read only, one business. It runs on demand (scripts/check-typed-values.ts) and once an upload's read has landed
 * (marketReportReader.ts, uploadAgainstReading.ts logUploadChecks), where it is logged and stops nothing.
 *
 * What it reads:
 *   1. His fields' values (entityAttributeValues, current): a field typed integer, number, money or date whose value is held
 *      as words; and any field's words that are wholly a figure with its unit ("24'", "18 ext", "$3,800 a month").
 *   2. Every contract's text and words facts, row by row: a value that is wholly a figure with its unit, money, or a day
 *      ("next June"). A words fact with a typed twin in its own contract (X beside XValue, XOn, XAt, XMonthly: the deal terms'
 *      words, a next step and its day; scripts/check-typed-twins.mjs DIFFERENT) is words by design and is not read.
 * A value is reported only when the WHOLE of it is a figure, money, a size or a day: an address, a suite or a note that has a
 * figure in it is words.
 */
import { and, eq, isNotNull, type SQL } from "drizzle-orm";
import { entityAttributeDefs, entityAttributeValues } from "../drizzle/schema";
import { getDb } from "./db";
import type { Col } from "./entities/facts";

export type ValueAsWords = {
  /** The contract's name ("market_listing"), or his field's kind of record. */ entity: string;
  /** The record's #id. */ recordId: number;
  /** The fact's name, or his field's key. */ field: string;
  value: string;
  /** What it is, kept as words: money, size, count, percent, day, or the field's own type. */ kind: string;
  /** Where it is: a contract's column, or one of his fields. */ where: "column" | "field";
};

const TYPED_TWIN = ["Value", "On", "At", "Monthly"];
const LONGEST = 48;
const MONTHS = "jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?";
// parse-only: the check's report of values kept as words, each kind by its whole shape; it decides nothing that runs.
const SHAPES: Array<[string, RegExp]> = [
  // parse-only: money, its figure with what follows it ("$3,800 a month", "$1.55/SF/mo NNN")
  ["money", /^\s*(about\s+|~\s*)?\$\s?\d[\d,]*(\.\d+)?\s*[kmKM]?(\s*(\/|per\b|a\b|an\b)?\s*[\w.]+){0,5}\s*$/],
  // parse-only: a size or a length with its unit ("24'", "11 ft 4 in", "6,000 SF")
  ["size", /^\s*\d[\d,]*(\.\d+)?\s*('|"|ft\b|feet\b|foot\b|in\b|inch(es)?\b|sf\b|rsf\b|usf\b|sq\.?\s*ft\b|square\s+feet\b|acres?\b)(\s*\d+(\.\d+)?\s*('|"|in\b|inch(es)?\b))?\s*(clear|high|tall)?\s*$/i],
  // parse-only: a count with its word ("18 ext", "4 dock doors", "36 months")
  ["count", /^\s*\d[\d,]*\s*(ext|exterior|int|interior|dock|docks|doors?|dock\s+doors?|grade|gl|dh|spaces?|stalls?|months?|mos?|days?|years?|yrs?|weeks?)\b\.?(\s+[a-z]+){0,2}\s*$/i],
  // parse-only: a percent ("3%", "3.5 %")
  ["percent", /^\s*\d+(\.\d+)?\s*(%|percent\b)\s*$/i],
  // parse-only: a day, as a date or in words ("2026-10-01", "10/1/26", "next June", "Oct 1, 2026", "Q3 2027"); a month alone
  // parse-only: ("May") may be a name, so a month needs its day, its year or a word before it
  ["day", new RegExp(`^\\s*(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}/\\d{1,2}/\\d{2,4}|q[1-4]\\s*\\d{4}|(next|this|last|early|mid|late)\\s+(${MONTHS})\\.?(\\s+\\d{1,2}(st|nd|rd|th)?)?(,?\\s+\\d{4})?|(${MONTHS})\\.?(\\s+\\d{1,2}(st|nd|rd|th)?(,?\\s+\\d{4})?|,?\\s+\\d{4}))\\s*$`, "i")],
];

/** The kind a value wholly is (money, size, count, percent, day), or null when it is words. Pure. */
export function figureKept(value: string): string | null {
  if (!value || value.length > LONGEST) return null;
  // parse-only: the check's report, by the shapes above; it decides nothing that runs
  for (const [kind, shape] of SHAPES) if (shape.test(value)) return kind;
  return null;
}

/** Every value of one business kept as words where it is a figure, money, a size or a day. Read only. Throws when it cannot read. */
export async function valuesAsWords(businessId: number): Promise<ValueAsWords[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const out: ValueAsWords[] = [];

  // 1. His fields: a typed field held as words, and any field's words that are wholly a figure.
  const fields = await db.select({ id: entityAttributeValues.recordId, entity: entityAttributeValues.entity, key: entityAttributeDefs.key, type: entityAttributeDefs.type,
    text: entityAttributeValues.valueText, number: entityAttributeValues.valueNumber, date: entityAttributeValues.valueDate })
    .from(entityAttributeValues).innerJoin(entityAttributeDefs, eq(entityAttributeDefs.id, entityAttributeValues.defId))
    .where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.current, true), isNotNull(entityAttributeValues.valueText)));
  for (const f of fields) {
    const text = String(f.text);
    const typed = f.type === "integer" || f.type === "number" || f.type === "money" || f.type === "date";
    const kind = typed ? `${f.type}, kept as words` : figureKept(text);
    if (kind) out.push({ entity: f.entity, recordId: f.id, field: f.key, value: text, kind, where: "field" });
  }

  // 2. Every contract's text and words facts: one read per contract, its text columns only.
  const { allContracts } = await import("./entities/registry");
  const seen = new Set<unknown>();
  for (const c of await allContracts()) {
    if (seen.has(c.table)) continue;
    seen.add(c.table);
    const facts = c.facts as Record<string, { kind: string; column?: Col }>;
    const words = Object.entries(facts).filter(([k, f]) => (f.kind === "text" || f.kind === "words") && f.column && !TYPED_TWIN.some((s) => facts[k + s]));
    if (!words.length) continue;
    const cols: Record<string, Col> = { id: c.idColumn };
    for (const [k, f] of words) cols[k] = f.column!;
    const rows = await db.select(cols as never).from(c.table as never).where(eq(c.tenantColumn as never, businessId) as SQL) as Array<Record<string, unknown>>;
    for (const r of rows) for (const [k] of words) {
      const v = r[k];
      if (typeof v !== "string") continue;
      const kind = figureKept(v);
      if (kind) out.push({ entity: c.name, recordId: Number(r.id), field: k, value: v, kind, where: "column" });
    }
  }
  return out;
}

/** One line for each value kept as words. Pure. */
export const valuesAsWordsLines = (found: ValueAsWords[]): string[] =>
  found.map((v) => `${v.entity} #${v.recordId} ${v.field} (${v.where === "field" ? "his field" : "column"}): "${v.value}" is ${v.kind}`);

/** After an upload's read has landed: the check, logged; it stops nothing (uploadAgainstReading.ts logUploadChecks). */
export async function logValuesAsWords(businessId: number, uploadId: number): Promise<void> {
  const found = await valuesAsWords(businessId);
  console.log(`[typed values] biz=${businessId} after upload #${uploadId}: ${found.length ? `${found.length} kept as words\n  ${valuesAsWordsLines(found).join("\n  ")}` : "none kept as words"}`);
}
