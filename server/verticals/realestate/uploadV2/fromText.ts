/**
 * A TYPED FACT PRINTED IN A SUITE'S TEXT, STORED IN ITS OWN FIELD (the owner's fix rule 1, 10-30: "Upload stores doors (and other typed
 * facts) found in report text like any other field"; the desk, 10-30: with a repair for reports already uploaded). A space's row in
 * the Oct 4 report says "1 Grade Level Door" only inside its leasing highlights, so its grade-level door count was empty and a reply said
 * the report lists no door. The reader now puts such a fact in its key at upload (prompt.ts); for a report already read, this repairs its
 * kept hand-back:
 *   1. each suite line with text among its extras and a typed key of FROM_TEXT empty is a candidate;
 *   2. Claude reads those texts and passes each typed fact a text states, with the words it is in (code reads no words: rule 4);
 *   3. a value goes in only where the key is empty (a value on file is never changed), typed by the key's own form, and only when the
 *      words it gives are in that suite's text (nothing is invented: rule 3);
 *   4. the amended lines are kept as a new reading (the old one stays: rule 5) and the document is saved again from it (resaveV2), so
 *      the listings and their readings take the facts by the upload's own save.
 */
import { SUITE_FIELDS, type SuiteLine } from "./handback";

/** The suite keys a text can state (a figure, a count, yes or no), and the extras key power (its amps, the listing's powerAmps: 0110). */
export const FROM_TEXT = ["grade_door_count", "dock_doors", "clear_height", "parking_spaces", "largest_contiguous_sf", "divisible", "year_built", "building_sf", "opex", "lease_kind", "sublease_ends"] as const;
/** The words a suite line keeps of its own that a typed fact may be stated in (its lease type and term: "Sublet", "Thru Dec 2028"). */
const OWN_WORDS = ["lease_type", "lease_term"] as const;
type Key = (typeof FROM_TEXT)[number];
const POWER = "power";

/** A suite line's texts: its lease type and term words, and each of its extras that is words, by key. Pure. */
export function textsOf(line: SuiteLine): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of OWN_WORDS) {
    const w = (line as unknown as Record<string, { value?: unknown } | undefined>)[k]?.value;
    if (typeof w === "string" && w.trim()) out[k] = w;
  }
  for (const [k, e] of Object.entries(line.extras ?? {})) {
    const t = typeof e?.value === "string" ? e.value : typeof e?.raw === "string" ? e.raw : null;
    if (t && t.trim()) out[k] = t;
  }
  return out;
}

/** The keys still empty on a line (power counts when the line keeps no power among its extras). Pure. */
export function emptyOf(line: SuiteLine): string[] {
  const l = line as unknown as Record<string, { value?: unknown } | undefined>;
  return [...FROM_TEXT.filter((k) => l[k]?.value == null), ...(line.extras?.[POWER] ? [] : [POWER])];
}

/** The lines to read: with text among their extras and a key empty. Pure. */
export function candidatesOf(lines: SuiteLine[]): number[] {
  return lines.flatMap((l, i) => (Object.keys(textsOf(l)).length && emptyOf(l).length ? [i] : []));
}

/** What Claude is asked, for the candidate lines of one document. Pure. */
export function instructionFor(lines: SuiteLine[], idx: number[]): string {
  const rows = idx.map((i) => JSON.stringify({ i, empty: emptyOf(lines[i]), texts: textsOf(lines[i]) })).join("\n");
  return `Each line below is one space of a market report: "texts" are the words printed for it that were kept as text, "empty" the typed facts it has no value for yet. `
    + `For each empty fact a text states for that space, write one JSON object per line: {"i": <the line's i>, "key": <the fact>, "value": <typed value>, "unit": <unit or null>, "raw": <the exact words it is stated in, copied from the text>}. `
    + `grade_door_count, dock_doors, parking_spaces: a count ("1 Grade Level Door" is 1; "no dock doors" is 0). clear_height: feet, unit "ft". largest_contiguous_sf, building_sf: square feet, unit "sf". year_built: the year. divisible: true or false. `
    + `opex: a figure with unit "usd_per_sf_per_month" or "usd_per_sf_per_year". power: amps, a number, unit "amps" ("400 Amps 3 phase" is 400). `
    + `lease_kind: "direct" or "sublease" (a sublet is a sublease). sublease_ends: for a sublease, the day it runs through, YYYY-MM-DD, the first day of the month named ("Thru Dec 2028" is 2028-12-01). `
    + `Write nothing for a fact no text states; never a guess, never a fact of another space. Write only the JSON lines.\n\n${rows}`;
}

export type Found = { i: number; key: string; value: unknown; unit?: unknown; raw: string };

/**
 * Claude's lines put on the suite lines: each only where the key is empty, typed by its form, and only when its words are in that suite's
 * texts. Returns the amended lines and what went in and what was turned back, with why. Pure.
 */
export function amend(lines: SuiteLine[], answer: string): { lines: SuiteLine[]; put: Found[]; turnedBack: Array<{ found: unknown; why: string }> } {
  const out = lines.map((l) => ({ ...l, extras: { ...(l.extras ?? {}) } })) as SuiteLine[];
  const put: Found[] = []; const turnedBack: Array<{ found: unknown; why: string }> = [];
  for (const raw of answer.split("\n").map((x) => x.trim()).filter(Boolean)) {
    let f: Found;
    try { f = JSON.parse(raw) as Found; } catch { turnedBack.push({ found: raw, why: "not whole JSON" }); continue; }
    const line = Number.isInteger(f.i) ? out[f.i] : undefined;
    if (!line) { turnedBack.push({ found: f, why: "no such line" }); continue; }
    if (!new Set(emptyOf(line)).has(f.key)) { turnedBack.push({ found: f, why: "not one of its empty facts" }); continue; }
    const words = typeof f.raw === "string" ? f.raw.trim() : "";
    // parse-only: the words Claude says it read, looked for in the texts it was given, so a value never stands on words not printed
    if (!words || !Object.values(textsOf(line)).some((t) => t.includes(words))) { turnedBack.push({ found: f, why: "its words are not in this space's texts" }); continue; }
    const page = line.page ?? null;
    if (f.key === POWER) {
      if (typeof f.value !== "number" || !(f.value > 0)) { turnedBack.push({ found: f, why: "power is a number of amps" }); continue; }
      line.extras[POWER] = { value: f.value, unit: "amps", basis: null, raw: words, page } as never;
      put.push(f); continue;
    }
    const form = SUITE_FIELDS[f.key as Key];
    const typed = form.safeParse({ value: f.value, unit: f.unit ?? null, basis: null, raw: words, page });
    if (!typed.success || typed.data.value == null) { turnedBack.push({ found: f, why: `not a ${f.key} value: ${typed.success ? "none" : typed.error.issues[0]?.message ?? "refused"}` }); continue; }
    (line as unknown as Record<string, unknown>)[f.key] = typed.data;
    put.push(f);
  }
  return { lines: out, put, turnedBack };
}

/** Claude's call: the instruction in, its JSON lines out. */
export type TextCall = (instruction: string) => Promise<string>;

/** The production call: the report reader's model. */
export const textCall: TextCall = async (instruction) => {
  const { invokeLLM } = await import("../../../_core/llm");
  const { modelFor } = await import("../../../_core/models");
  const out = await invokeLLM({ model: modelFor.reportCodeReader(), purpose: "upload.typedFromText", messages: [{ role: "user", content: instruction }] });
  const c = out.choices[0]?.message?.content;
  return typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => ("text" in x ? String((x as { text: string }).text) : "")).join("") : "";
};

/**
 * ONE UPLOADED REPORT REPAIRED: its newest kept hand-back read for typed facts in its texts, amended, kept as a new reading, and the
 * document saved again from it. `dry`: what would be read, nothing called or written.
 */
export async function repairFromText(businessId: number, uploadId: number, opts: { call?: TextCall; dry?: boolean } = {}): Promise<
  { why: string } | { candidates: number; textChars: number; put?: Found[]; turnedBack?: Array<{ found: unknown; why: string }>; saved?: { suitesStored: number; propertiesStored: number } | { why: string } }> {
  const { getBusinessDocumentOf, getDb } = await import("../../../db");
  const { uploadReadings } = await import("../../../../drizzle/schema");
  const { and, desc, eq } = await import("drizzle-orm");
  const doc = (await getBusinessDocumentOf(businessId, uploadId)) as { id: number; extractedText?: string | null } | undefined;
  if (!doc) return { why: `upload #${uploadId} is not on file` };
  // The newest hand-back kept, read through the reading's contract (R3, 2.10 B).
  const { rowsOf } = await import("../../../entities/store");
  const { UPLOAD_READING } = await import("../entities/uploadReading");
  const kept = (await rowsOf<typeof uploadReadings.$inferSelect>(UPLOAD_READING, businessId, { uploadId: [uploadId], format: ["jsonl"] })).reduce<typeof uploadReadings.$inferSelect | undefined>((a, r) => (!a || r.id > a.id ? r : a), undefined);
  if (!kept) return { why: `upload #${uploadId} has no hand-back of the upload pipeline kept` };
  const rows = kept.rowsFile.split("\n").filter(Boolean).map((l) => JSON.parse(l) as { line: SuiteLine; fallback: boolean });
  const lines = rows.map((r) => r.line);
  const idx = candidatesOf(lines);
  const instruction = instructionFor(lines, idx);
  if (opts.dry || !idx.length) return { candidates: idx.length, textChars: idx.length ? instruction.length : 0 };
  const answer = await (opts.call ?? textCall)(instruction);
  const done = amend(lines, answer);
  if (!done.put.length) return { candidates: idx.length, textChars: instruction.length, put: [], turnedBack: done.turnedBack };
  const about = JSON.parse(kept.labelsFile) as { properties: import("./handback").PropertyLine[]; parserId: number | null; reportDate?: string | null };
  const { keepHandBack, resaveV2 } = await import("./keep");
  await keepHandBack(businessId, uploadId, doc.extractedText ?? "", done.lines, rows.map((r) => r.fallback), about.properties, about.parserId, about.reportDate ?? null);
  const saved = await resaveV2(businessId, uploadId);
  return { candidates: idx.length, textChars: instruction.length, put: done.put, turnedBack: done.turnedBack, saved };
}
