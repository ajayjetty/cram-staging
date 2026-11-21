/**
 * ONE RESOLVER: WHICH RECORD HE MEANS, BY ITS ID (MASTER 11-03 item 2.8, "one resolver + context"; IMPACT-2.8, passed by the checker).
 *
 * Every name or reference he says (a client by name, "the dental client", "that deal", "the second one", a contact's first name) reaches a record id here and
 * nowhere else. Claude reads his words and passes a typed reference; code never reads words (rules 3 and 4):
 *   { by: "id", kind, id }            the record by its #id, read in this account;
 *   { by: "shown", n }                row n of the last list shown in this conversation (shownListRows, stored with the conversation);
 *   { by: "value", kind, field, value } a field that names the kind (its contract's identity list) equal, whole, to the value.
 * Several records: every one comes back, and Claude asks which ({ ask }). None: every record of the kind comes back as candidates, uncut
 * (rule 1), for Claude to read; with no kind, the nameable kinds and how many each holds, so Claude names the kind or asks (DECISIONS 1ce).
 * Each no-match logs its row count and bytes: the cost is seen, never a stop.
 *
 * Shared code: it names no trade. The kinds and their identity fields come from the registry.
 */
import { and, desc, eq } from "drizzle-orm";
import { getDb } from "./db";
import { shownListRows } from "../drizzle/schema";
import { currentThread } from "./_core/threadScope";
import { shownKept } from "./_core/turnPayload";
import { execQueryRecordsTyped } from "./records/queryRecords";
import type { RecordKind } from "./records/types";

export type Ref =
  | { by: "id"; kind: string; id: number }
  | { by: "shown"; n: number }
  | { by: "value"; kind: string; field: string; value: string | number };

export type Named = { kind: string; id: number; display: string };

export type Resolved =
  | { one: Named }
  | { ask: Named[] }
  | { none: true; candidates: Named[] }
  | { none: true; kinds: Array<{ kind: string; count: number }> }
  | { none: true; shown: "no list shown" | { size: number } }
  | { refused: string };

/** The fields that name a record of this kind: its contracts' identity lists (defineEntity.ts EntitySpec.identity). */
export async function identityOf(kind: RecordKind): Promise<string[]> {
  const { allEntities } = await import("./entities/registry");
  const all = await allEntities();
  const out = new Set<string>();
  for (const name of kind.entities ?? []) for (const f of all.get(name)?.identity ?? []) out.add(f);
  return Array.from(out);
}

/** The kinds a record can be named in: each with an identity field. */
export async function nameableKinds(kinds: RecordKind[]): Promise<RecordKind[]> {
  const out: RecordKind[] = [];
  for (const k of kinds) if (k.entities?.length && (await identityOf(k)).length) out.push(k);
  return out;
}

const PAGE = 500;

/** Every record of the kind that meets the conditions, read page after page to the end: nothing cut (rule 1). */
async function everyRow(businessId: number, kind: RecordKind, kinds: RecordKind[], tz: string, where: Array<{ field: string; op: "eq"; value: unknown }> = [], ids?: number[]): Promise<Named[] | { refused: string }> {
  const rows: Named[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const o = await execQueryRecordsTyped(businessId, { kind: kind.kind, select: [], where, ...(ids ? { ids } : {}), limit: PAGE, offset, includeClosed: true }, kinds, tz);
    if ("refused" in o) return { refused: o.refused.join("; ") };
    if (!("rows" in o)) return { refused: `the ${kind.plural} could not be listed` };
    for (const r of o.rows) rows.push({ kind: kind.kind, id: r.id, display: r.label });
    if (!o.hasMore) return rows;
  }
}

/** How many records the kind holds in this account. */
async function countOf(businessId: number, kind: RecordKind, kinds: RecordKind[], tz: string): Promise<number> {
  const o = await execQueryRecordsTyped(businessId, { kind: kind.kind, select: [], limit: 1, includeClosed: true }, kinds, tz);
  if (!("rows" in o)) throw new Error(`the ${kind.plural} could not be counted`);
  return o.total;
}

/** The no-match's cost, said in the log: the kind, its rows and the bytes handed to Claude. */
function logNoMatch(businessId: number, what: string, rows: number, payload: unknown): void {
  console.log(`[resolver] biz=${businessId} no match: ${what}, ${rows} row(s), ${Buffer.byteLength(JSON.stringify(payload))} bytes handed`);
}

/** The last list shown in this conversation, in its order: the rows of its latest moment, last list. [] when none was shown. */
export async function lastShown(businessId: number, thread: number = currentThread()): Promise<Array<{ kind: string; recordId: number; position: number }>> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [latest] = await db.select({ shownAt: shownListRows.shownAt, listNo: shownListRows.listNo }).from(shownListRows)
    .where(and(eq(shownListRows.businessId, businessId), eq(shownListRows.thread, thread)))
    .orderBy(desc(shownListRows.shownAt), desc(shownListRows.listNo)).limit(1);
  if (!latest) return [];
  const rows = await db.select({ kind: shownListRows.kind, recordId: shownListRows.recordId, position: shownListRows.position }).from(shownListRows)
    .where(and(eq(shownListRows.businessId, businessId), eq(shownListRows.thread, thread), eq(shownListRows.shownAt, latest.shownAt), eq(shownListRows.listNo, latest.listNo)))
    .orderBy(shownListRows.position);
  return rows;
}

/** WHICH RECORD HE MEANS (above). A read that fails throws: "nothing found" is never said of records not read (G8). */
export async function resolveRef(businessId: number, ref: Ref, kinds: RecordKind[], tz: string): Promise<Resolved> {
  if (ref.by === "shown") {
    // A list printed earlier in this same message is kept first (job round 1's list is round 2's), and one not kept is said, never read past.
    const notKept = await shownKept();
    if (notKept.length) return { refused: notKept.join(" ") };
    const list = await lastShown(businessId);
    if (!list.length) return { none: true, shown: "no list shown" };
    const row = list.find((r) => r.position === ref.n);
    if (!row) return { none: true, shown: { size: list.length } };
    return resolveRef(businessId, { by: "id", kind: row.kind, id: row.recordId }, kinds, tz);
  }
  const kind = kinds.find((k) => k.kind === ref.kind && k.entities?.length);
  if (!kind) return { refused: `there is no kind ${JSON.stringify(ref.kind)}; the kinds are ${kinds.filter((k) => k.entities?.length).map((k) => k.kind).join(", ")}` };
  if (ref.by === "id") {
    const found = await everyRow(businessId, kind, kinds, tz, [], [Number(ref.id)]);
    if ("refused" in found) return found;
    return found.length ? { one: found[0] } : { none: true, candidates: [] };
  }
  const fields = await identityOf(kind);
  // parse-only: a field name looked up in the identity list (machine data), no word of his
  if (!fields.includes(ref.field)) return { refused: `${ref.field} does not name a ${kind.label}; the fields that do: ${fields.join(", ") || "none"}` };
  const found = await everyRow(businessId, kind, kinds, tz, [{ field: ref.field, op: "eq", value: ref.value }]);
  if ("refused" in found) return found;
  if (found.length === 1) return { one: found[0] };
  if (found.length > 1) return { ask: found };
  const candidates = await everyRow(businessId, kind, kinds, tz);
  if ("refused" in candidates) return candidates;
  const out = { none: true as const, candidates };
  logNoMatch(businessId, kind.kind, candidates.length, out);
  return out;
}

/** A name said with no kind: the nameable kinds with how many each holds, no rows (DECISIONS 1ce); Claude names the kind or asks. */
export async function kindsToName(businessId: number, kinds: RecordKind[], tz: string): Promise<Resolved> {
  const out: Array<{ kind: string; count: number }> = [];
  for (const k of await nameableKinds(kinds)) out.push({ kind: k.kind, count: await countOf(businessId, k, kinds, tz) });
  const res = { none: true as const, kinds: out.filter((k) => k.count > 0) };
  logNoMatch(businessId, "no kind given", res.kinds.length, res);
  return res;
}

/** The same, for code that holds only the account: its kinds (verticalModule.ts recordsFor) and its zone (zone.ts zoneOfId). */
export async function resolveFor(businessId: number, ref: Ref): Promise<Resolved> {
  const [{ recordsFor }, { zoneOfId }] = await Promise.all([import("./verticalModule"), import("./zone")]);
  const [kinds, tz] = await Promise.all([recordsFor(businessId), zoneOfId(businessId)]);
  return resolveRef(businessId, ref, kinds, tz);
}

/**
 * THE SAME, ON ROWS A WRITE HAS ALREADY READ (item 2.8): a door inside a write's transaction (new_client, a contact's tie) cannot run a walled
 * read (tenant.ts readInWall), so it hands the rows it read, every one, uncut. The name equal whole is the one; several are asked about;
 * none hands every row as a candidate, its cost logged. Pure but for the log.
 */
export function resolveAmong<T>(businessId: number, kind: string, rows: T[], idOf: (row: T) => number, nameOf: (row: T) => string | null | undefined, value: string): Resolved {
  const named = (r: T): Named => ({ kind, id: idOf(r), display: nameOf(r) ?? "" });
  const found = namedExactly(rows, nameOf, value);
  if (found.length === 1) return { one: named(found[0]) };
  if (found.length > 1) return { ask: found.map(named) };
  const out = { none: true as const, candidates: rows.map(named) };
  logNoMatch(businessId, kind, rows.length, out);
  return out;
}

/** A resolved reference as data for Claude beside a tool's refusal: the one, the several to ask about, or the candidates. */
export function resolvedData(r: Resolved): Record<string, unknown> {
  return "one" in r ? { one: r.one } : "ask" in r ? { ask: r.ask } : "refused" in r ? { refused: r.refused } : { ...r };
}

/**
 * THE CLIENT DOOR'S NAME COMPARE (DECISIONS 1ga, the owner, 11-04; for the client door only): the name said and the contact's name are
 * equal once each is folded to lower case with its runs of spaces made one and its ends trimmed. One exact compare of the two folded
 * names: no word, part or near name is read; a near name goes to Claude as candidates (new_client). Pure.
 */
export function sameClientName(said: string, stored: string): boolean {
  const fold = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean).join(" "); // parse-only: folds case and spacing, no word read
  return fold(said) !== "" && fold(said) === fold(stored);
}

/**
 * THE ONE NAME COMPARE (item 2.8): the rows whose name is exactly the value given, whole, as stored. No case, spacing or word is read
 * (rule 4); a near name is Claude's to weigh from the candidates, and his samePerson word decides (DECISIONS 1bi, 1cd). Pure.
 */
export function namedExactly<T>(rows: T[], nameOf: (row: T) => string | null | undefined, value: string): T[] {
  return rows.filter((r) => { const n = nameOf(r); return n != null && n !== "" && n === value; });
}

/**
 * THE LAST LIST SHOWN, AS CLAUDE IS HANDED IT EACH MESSAGE (item 2.8, the generated entry of the focus block): each row by its place,
 * its #id and its name as the record has it now, read fresh by kind. Null when none was shown. A row whose record is gone is left
 * with no name, never dropped, so the places stay as he saw them.
 */
export async function lastListShown(businessId: number, kinds: RecordKind[], tz: string): Promise<{ kind: string; rows: Array<{ n: number; id: number; display: string | null }> } | null> {
  const list = await lastShown(businessId);
  if (!list.length) return null;
  const names = new Map<string, string>();
  for (const kindName of Array.from(new Set(list.map((r) => r.kind)))) {
    const kind = kinds.find((k) => k.kind === kindName && k.entities?.length);
    if (!kind) continue;
    const found = await everyRow(businessId, kind, kinds, tz, [], list.filter((r) => r.kind === kindName).map((r) => r.recordId));
    if ("refused" in found) throw new Error(found.refused);
    for (const f of found) names.set(`${f.kind}:${f.id}`, f.display);
  }
  return { kind: Array.from(new Set(list.map((r) => r.kind))).join(" and "), rows: list.map((r) => ({ n: r.position, id: r.recordId, display: names.get(`${r.kind}:${r.recordId}`) ?? null })) };
}
