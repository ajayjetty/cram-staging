/**
 * QUERY_RECORDS, THE TOOL (the owner's architecture, 10-20, step 1; his words 10-21: "Keep permissions, visibility, dates, and UI
 * data contracts in code. Let Claude handle interpretation, selection, and reasoning."). The one read of every record kind, as the
 * chat, an unattended turn and an outside client call it: the typed read itself is queryRecords.ts; here is what it hands back.
 * - The rows, the total, the page and what is unknown, as data for Claude.
 * - The card under the answer: every record found, in the order asked (listCard.ts), what the right panel shows.
 * - A kind's named views (types.ts ViewSpec), by view, targetId and viewArgs; a view of many is narrowed by the same typed
 *   conditions as a list.
 * - The records the last list of each kind found, per conversation ("those"), with the conditions it was asked by.
 * - What is not all in yet (a file still being read), as a fact.
 * Shared code: it names no trade.
 */
import { PERIODS } from "./dates";
import { z } from "zod";
import { toolDescription } from "../router/describe";
import { LOOP_TOOLS } from "../router/loopTools";
import { inList } from "../inList";
import { toolSchemaOf } from "../toolSchema";
import type { ListCard } from "../../shared/cards";
import { addTurnCard, addTurnPrinted, setCardRedo, turnCards, turnPrinted } from "../_core/turnPayload";
import { modelText, printFound, printSaid, readResult } from "./renderRecords";
import { printedText } from "../../shared/printedList";
import { optionalRead } from "../notRead";
import { besideOf, listCardOf } from "./listCard";
import { execQueryRecordsTyped, QUERY_RECORDS_TYPED, type Condition, type QueryArgsTyped, type QueryOut } from "./queryRecords";
import type { Fact, PartialFile, RecordKind, RecordRow, ViewOnly } from "./types";
import { notDone, refusedCall } from "../_core/notDone";

export const QUERY_RECORDS = QUERY_RECORDS_TYPED;

export type QueryToolArgs = QueryArgsTyped & {
  /** One of the kind's named views; targetId for a view of one record; viewArgs its own arguments. */
  view?: string; targetId?: number | string; viewArgs?: Record<string, unknown>;
  /** The records' own words opened on the card (a campaign's email as written). */
  withBody?: boolean;
};

const OPS = ["eq", "ne", "lt", "lte", "gt", "gte", "between", "in", "not_in", "contains", "is_set", "is_empty"] as const;
const PAGE = 500;

// ── What is said beside the rows ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * WHETHER THE RECORDS ASKED ABOUT ARE ALL IN (QuerySpec.partial), from the typed state, as data (plan 11-03, 2.3: a result carries data, no
 * note to Claude): each file still being added, read or opened, or read only in part. Null when all are in; a state that could not be read
 * is `{ unread: true }`, never all in (G8).
 */
export type PartialOf = { unread: true } | { files: Array<{ fileName: string; state: string; kept?: number; total?: number }> };
export async function partialOf(kind: RecordKind, businessId: number): Promise<PartialOf | null> {
  const partial = kind.query?.partial;
  if (!partial) return null;
  let files: PartialFile[];
  try { files = await partial(businessId); }
  catch (e) {
    console.error(`[records] biz=${businessId}: whether every file of his ${kind.plural} is in could not be read: ${(e as Error)?.message ?? e}`);
    return { unread: true };
  }
  if (!files.length) return null;
  return { files: files.map((f) => ({ fileName: f.fileName, state: f.state, ...(f.kept != null ? { kept: f.kept } : {}), ...(f.total ? { total: f.total } : {}) })) };
}

/**
 * THE CARD SHOWS THE RECORDS THE ANSWER IS ABOUT (the owner's choice A, 10-20, #16/#19). The ids are the answer's own, typed in
 * its note (`shown`). The turn's list card holding most of them goes first among the turn's cards; its rows and table are exactly
 * those, in that order; every other match is kept under `rest`, one tap away, never cut; its title says how many. Returns whether
 * one changed.
 */
export function showAnswered(ids: number[] | "all" | undefined): boolean {
  if (ids == null || ids === "all") return false;
  const cards = turnCards();
  // EVERY SEARCH CARD OF THE TURN, NOT ONLY THE ONE HOLDING MOST (the owner 10-24: "When is <client>'s tour, and who's the contact?"
  // showed a card of 14 deals read on the way): each shows the records the answer named; one it named none of keeps all of them under
  // `rest` and shows none (shared/answerCards.ts). Typed ids; no word read.
  const lists = cards.filter((c): c is ListCard => c.kind === "list" && !!(c as ListCard).about?.read && c.rows.some((r) => r.id != null));
  // The lists printed in the answer show the same records, in the same order, as the cards (renderRecords.ts printFound).
  for (const list of turnPrinted()) {
    if (!list.noun) continue;
    const want = ids.filter((id, i) => ids.indexOf(id) === i && list.ids.indexOf(id) >= 0);
    if (want.length) addTurnPrinted({ ...list, ids: want, lines: want.map((id) => list.lines[list.ids.indexOf(id)]) });
  }
  if (!lists.length) return false;
  const count = (c: ListCard) => ids.filter((id) => c.rows.some((r) => r.id === id)).length;
  for (const card of lists) {
    const want = ids.filter((id, i) => ids.indexOf(id) === i && card.rows.some((r) => r.id === id));
    const isShown = (id: number | undefined) => id != null && want.indexOf(id) >= 0;
    const inOrder = <R extends { id?: number }>(rows: R[]) => want.map((id) => rows.find((r) => r.id === id)).filter((r): r is R => !!r);
    card.rest = { rows: card.rows.filter((r) => !isShown(r.id)), ...(card.table ? { tableRows: card.table.rows.filter((r) => !isShown(r.id)) } : {}) };
    card.rows = inOrder(card.rows);
    if (card.table) card.table = { ...card.table, rows: inOrder(card.table.rows) };
    card.total = want.length;
    // The records it shows are the ones the answer named (CardAbout; L110).
    if (card.about) card.about = { ...card.about, records: card.about.records.filter((r) => isShown(r.id)) };
    if (card.noun) card.title = `${want.length} ${want.length === 1 ? card.noun.one : card.noun.many}`;
  }
  const first = lists.map((c) => ({ c, n: count(c) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)[0]?.c;
  const at = first ? cards.indexOf(first) : -1;
  if (at > 0) { cards.splice(at, 1); cards.unshift(first!); }
  return true;
}

// ── The read ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Every record id a query finds, in its order, page by page (never cut). */
async function allIds(businessId: number, args: QueryArgsTyped, kinds: RecordKind[], tz: string): Promise<number[]> {
  const ids: number[] = [];
  for (;;) {
    const o = await execQueryRecordsTyped(businessId, { ...args, select: [], limit: PAGE, offset: ids.length, describe: undefined, aggregate: undefined }, kinds, tz);
    if (!("rows" in o)) return ids;
    ids.push(...o.rows.map((r) => r.id));
    if (!o.hasMore || !o.rows.length) return ids;
  }
}

/** A named view, run (types.ts ViewSpec): a view of one record by its #id; a view of many narrowed by the call's typed conditions. */
async function runView(businessId: number, kind: RecordKind, args: QueryToolArgs, kinds: RecordKind[], tz: string, nowMs: number): Promise<string> {
  const views = kind.views ?? {};
  const v = views[String(args.view)];
  if (!v) return refusedCall(JSON.stringify({ refused: [`${kind.kind} has no view ${JSON.stringify(args.view)}; its views: ${Object.keys(views).join(", ") || "none"}`] }));
  let row: RecordRow | null = null;
  // A VIEW OF ONE RECORD ASKED OF SEVERAL BY THEIR IDS (RC1, Flow 11: "summarize all three deals" read each deal's parts one by one and
  // missed their bookings and their listings' printed numbers): the view of each, in the order given, one after the other.
  if (v.one && (args.targetId == null || String(args.targetId).trim() === "") && (args.ids?.length ?? 0) > 1 && !args.where?.length && !args.anyOf?.length) {
    const each: string[] = [];
    for (const id of args.ids!) each.push(await runView(businessId, kind, { ...args, ids: undefined, targetId: `#${id}` } as QueryToolArgs, kinds, tz, nowMs));
    return each.join("\n\n");
  }
  if (v.one) {
    // parse-only: our own #id format
    const id = args.targetId != null && String(args.targetId).trim() !== "" ? Number(String(args.targetId).trim().replace(/^#/, "")) : NaN;
    if (!Number.isInteger(id) || id <= 0) return `${refusedCall(JSON.stringify({ refused: [`the ${String(args.view)} view is of one ${kind.label}: targetId, its #id`] }))}${await candidatesOf(businessId, kind, kinds, tz)}`;
    if (kind.kind === "client_search") (await import("../_core/turnPayload")).noteSearchWorked(id);
    try { [row] = await kind.read(businessId, [id]); }
    catch { return notDone(`I could not read your ${kind.plural} just now. Ask me again in a moment.`); }
    if (!row) {
      const more = kind.notFound ? await kind.notFound(businessId, id).catch((e) => optionalRead("notFound (an empty answer is used in its place)", e) ?? null) : null;
      return `There is no ${kind.label} #${id}.${more ? `\n\n${more}` : ""}`;
    }
  }
  const form = z.object(v.form ?? {}).strict().safeParse(args.viewArgs ?? {});
  if (!form.success) return refusedCall(JSON.stringify({ refused: form.error.issues.map((i) => `${i.path.join(".") || "the view"}: ${i.message}`) }));
  let only: ViewOnly | undefined;
  if (args.where?.length || args.anyOf?.length || args.ids?.length) {
    if (!v.filtered) return refusedCall(JSON.stringify({ refused: [`the ${String(args.view)} view of ${kind.plural} is not narrowed by conditions`] }));
    const check = await execQueryRecordsTyped(businessId, { kind: kind.kind, where: args.where, anyOf: args.anyOf, ids: args.ids, includeClosed: args.includeClosed, select: [], limit: 1 }, kinds, tz);
    if ("refused" in check) return refusedCall(JSON.stringify(check));
    const ids = await allIds(businessId, { kind: kind.kind, where: args.where, anyOf: args.anyOf, ids: args.ids, includeClosed: args.includeClosed }, kinds, tz);
    only = { ids: new Set(ids), said: [], none: [] };
  }
  const out = await v.run(businessId, row, form.data as Record<string, unknown>, { tz, nowMs, ...(only ? { only } : {}) });
  if (out.card) addTurnCard(out.card as never);
  // A VIEW'S ANSWER IS PRINTED AS ITS CODE BUILT IT (plan 11-03, 2.3): its lines go in the answer's words by code (routers.ts finishTurn), and
  // the result carries them as data.
  // The screen gets its lines (no ids); Claude reads the view's own text, every record's #id kept (1dg).
  if (!kind.quietRead) printSaid(kind.kind, out.text, out.listed ?? []);
  return readResult(modelText(out.text), { kind: kind.kind, view: String(args.view), ...(out.listed?.length ? { ids: out.listed } : {}) });
}

/**
 * THE RECORDS A CALL WITH NO #id COULD MEAN, WITH THEIR IDS (a write or a view of one record that came with no targetId): the
 * kind's records by name and #id, so Claude picks the one he means or asks him which. Nothing is shown on his screen.
 */
export async function candidatesOf(businessId: number, kind: RecordKind, kinds: RecordKind[], tz: string): Promise<string> {
  if (!kind.entities?.length) return "";
  const o = await execQueryRecordsTyped(businessId, { kind: kind.kind, select: [], limit: PAGE }, kinds, tz);
  if (!("rows" in o)) return "";
  return `\n\n${JSON.stringify({ onFile: { kind: kind.kind, total: o.total, rows: o.rows.map((r) => ({ id: r.id, name: r.label })), ...(o.hasMore ? { more: true } : {}), ...(o.leftOut ? { leftOut: o.leftOut } : {}) } })}`;
}

/**
 * THE DOOR, FOR ONE BUSINESS: the account from the session only. A read of rows puts its card on the turn and keeps its records as
 * "those"; what Claude reads is the read's own output, with the facts it cannot see otherwise beside it.
 */
/** The changes held for his yes on these records of the kind, as data (each waiting, never on file); [] for none. Throws when unread. */
type Waiting = Array<{ change: number; record: number; what: string; wouldSet: unknown }>;
async function heldOnRows(businessId: number, kind: RecordKind, ids: number[], kinds: RecordKind[]): Promise<Waiting> {
  if (!ids.length) return [];
  const [{ getDb }, { recordChanges }, { and, eq, inArray }, { heldChangeSaid, addedShown }] = await Promise.all([import("../db"), import("../../drizzle/schema"), import("drizzle-orm"), import("./change")]);
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const names = [kind.kind, ...(kind.was ?? [])];
  const held = await db.select().from(recordChanges).where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.status, "held"), inArray(recordChanges.kind, names), inList(recordChanges.recordId, ids)));
  return held.map((h) => ({ change: h.id, record: Number(h.recordId), what: heldChangeSaid(h, kinds), wouldSet: addedShown((h.patch ?? {}) as never) }));
}

/** What a read of a market listing takes (the plan 11-02, step 8): its kind, the listings by #id, and how the rows come back. */
const LISTING_READ_BY_ID = ["kind", "ids", "select", "withBody", "describe", "includeClosed"];
/** A listing's own name, its address and its suite, the only fields a named lookup may condition on, and how. */
const LISTING_NAME_FIELDS = ["address", "space"];
const LISTING_NAME_OPS = ["eq", "contains"];
/**
 * A COUNT OF HIS LISTINGS, OVERALL OR IN ONE FILE (the plan's K8.4: "how many listings in this file" answers its number): a count judges no
 * listing against a need, so it stays. Its only condition may be the file the listings came from, is; every other measure, condition, sort or
 * group is match's or compare's.
 */
const LISTING_COUNT_FIELDS = ["lastFileName"];

/**
 * WHAT CLAUDE IS TOLD A READ OF HIS LISTINGS TAKES, MADE FROM THE SAME LISTS listingReadRefusal checks (toolgen, 11-04; COST-1104 T7: the line
 * offered a filter by upload that the check refused, and the read was lost). query_records' catalogue line for market_listing. Pure.
 */
export const LISTING_READ_SAID = `Read here by ${LISTING_READ_BY_ID.filter((k) => k !== "kind").join(", ")}; or where on ${LISTING_NAME_FIELDS.join(" or ")} (op ${LISTING_NAME_OPS.join(" or ")}); `
  + `or aggregate count, where only ${LISTING_COUNT_FIELDS.join(", ")} eq. Nothing else is taken: which spaces fit a client's search is match (searchId); what spaces cost side by side is compare (listingIds)`;

/**
 * WHAT A READ OF HIS LISTINGS TAKES (the plan 11-02, step 8; DECISIONS 1el on 26452). A named listing is looked up by its #id, or by
 * conditions on its own name alone (LISTING_NAME_FIELDS, is or contains), where or anyOf; describe lists its fields. Any other condition,
 * a sort, a count but one, a group or a text search judges or ranks his listings, and is match's or compare's. The refusal names the fields
 * as the kind has them, from the same lists (26452: it said "suite", the kind's field is space, and refused all five tries). By the call's
 * typed keys, fields and ops; no word read. null: taken. Pure.
 */
export function listingReadRefusal(args: QueryToolArgs): string | null {
  const conds = [...((args.where ?? []) as Array<{ field?: string; op?: string }>), ...((args.anyOf ?? []) as Array<Array<{ field?: string; op?: string }>>).flat()];
  const byName = conds.length > 0 && conds.every((c) => LISTING_NAME_FIELDS.indexOf(String(c.field)) >= 0 && LISTING_NAME_OPS.indexOf(String(c.op)) >= 0);
  const agg = args.aggregate as { measure?: unknown; groupBy?: unknown; field?: unknown; grain?: unknown } | undefined;
  const aCount = !!agg && agg.measure === "count" && agg.groupBy == null && agg.field == null && agg.grain == null && !args.anyOf
    && ((args.where ?? []) as Array<{ field?: string; op?: string }>).every((c) => LISTING_COUNT_FIELDS.indexOf(String(c.field)) >= 0 && c.op === "eq");
  const asked = Object.keys(args ?? {}).filter((k) => args[k as keyof QueryToolArgs] !== undefined && LISTING_READ_BY_ID.indexOf(k) < 0 && !(byName && (k === "where" || k === "anyOf")) && !(aCount && (k === "aggregate" || k === "where")));
  const offField = conds.map((c) => String(c.field)).filter((f, i, all) => LISTING_NAME_FIELDS.indexOf(f) < 0 && all.indexOf(f) === i);
  if (!asked.length && (args.ids?.length || byName || aCount || args.describe === true)) return null;
  return `his listings are read here by their #id (ids), or by where on ${LISTING_NAME_FIELDS.join(" or ")} (op ${LISTING_NAME_OPS.join(" or ")}) only`
    + `${asked.length ? `; not taken: ${asked.join(", ")}` : ""}${offField.length ? `; not a listing's name field: ${offField.join(", ")}` : ""}`
    + ". Which spaces fit a client's search is match (searchId); what spaces cost side by side is compare (listingIds)";
}

export async function runQueryRecords(businessId: number, args: QueryToolArgs, kinds: RecordKind[], tz: string,
  opts: { nowMs?: number } = {}): Promise<{ text: string }> {
  const nowMs = opts.nowMs ?? Date.now();
  const kind = kinds.find((k) => k.kind === args?.kind);
  // A CALL TURNED BACK IN ITS OWN ANSWER IS A PART NOT DONE (bug lane A3, 10-28: "note has no field dealId" was a refusal the answer check
  // did not count): each refusal below is marked where it is made (_core/notDone.ts).
  if (!kind) return { text: refusedCall(JSON.stringify({ refused: [`there is no kind ${JSON.stringify(args?.kind)}; the kinds are ${kinds.filter((k) => k.entities?.length).map((k) => k.kind).join(", ")}`] })) };
  // OFFSET IS THE ONLY WAY ON (the desk 10-28): a page passed anyway is turned back, never read as row 0 (a typed key, no word read).
  if (args && "page" in args) return { text: refusedCall(JSON.stringify({ refused: ["page is not an input: pass offset, the nextOffset the last answer gave (from 0)"] })) };
  if (args.view) return { text: await runView(businessId, kind, args, kinds, tz, nowMs) };
  // NO RANKING OR FILTERING OF HIS LISTINGS OUTSIDE match() (the plan 11-02, step 8; the owner: "close the AI's own listing search; direct lookup
  // of a named listing stays"): a market listing is read here by its #id only; a filter, a sort, a count, a group or a text search is turned
  // back, pointed to match and compare. By the call's typed inputs; no word read.
  if (kind.kind === "market_listing") {
    const refused = listingReadRefusal(args);
    if (refused) return { text: refusedCall(JSON.stringify({ refused: [refused] })) };
  }
  // A RECORD ASKED FOR BY ITS #ID IS NEVER READ AS ALL OF THEM (the owner 10-24, live 17:08: targetId 421 with no view was dropped here,
  // and every one of his 14 deals came back on a card). targetId belongs to a view; with none, Claude is told the input that reads it.
  if (args.targetId != null && args.targetId !== "" && !args.ids?.length) return { text: refusedCall(JSON.stringify({ refused: [`targetId reads one record only with a view; to read ${kind.kind} #${String(args.targetId)} itself, pass ids [${String(args.targetId)}]`] })) };
  const { view: _v, targetId: _t, viewArgs: _a, withBody, ...typed } = args;
  const out: QueryOut = await execQueryRecordsTyped(businessId, typed, kinds, tz);
  if ("catalog" in out && kind.views && Object.keys(kind.views).length) return { text: JSON.stringify({ ...out, views: viewsSaid(kind) }) };
  if (!("rows" in out)) return { text: "refused" in out ? refusedCall(JSON.stringify(out)) : JSON.stringify(out) };
  // RECORDS READ BY THEIR IDS, IN THE ORDER CLAUDE NAMED THEM (the owner's #84, 10-21, trace 3970: the answer ranked five
  // listings lowest rent first and the panel listed them as stored, $3.41 first): with no sort asked, the rows, the card and the
  // panel keep the order of the ids passed. Nothing is sorted by us; a sort asked is kept as asked.
  const named = typed.ids?.length && !typed.sort?.length ? new Map(typed.ids.map((id, i) => [Number(id), i] as const)) : null;
  const inNamedOrder = <T,>(xs: T[], idOf: (x: T) => number) => (named ? xs.slice().sort((a, b) => (named.get(idOf(a)) ?? 0) - (named.get(idOf(b)) ?? 0)) : xs);
  if (named) out.rows = inNamedOrder(out.rows, (r) => r.id);
  // A RECORD READ CARRIES ITS PARTS (the owner's FIX2 rule 3; FIX4 B, 11-01: run 1's T23 read the Oct 4 shortlist by its search, not by
  // its #id, and got no rows): every read that gives rows, however it found them, carries each row's parts, the children its kind's
  // contracts declare read whole (defineEntity parent.read, childRecords.ts): a ranking's rows with their spaces and buildings, a survey's
  // places and spaces, a letter's lines. Read after the read's own wall. A select names the facts asked and nothing more.
  if (!typed.select?.length && out.rows.length) {
    const [{ partsOf }, { allContracts }] = await Promise.all([import("./childRecords"), import("../entities/registry")]);
    const mine = new Set(kind.entities ?? []);
    const ids = out.rows.map((r) => r.id);
    for (const c of (await allContracts()).filter((x) => mine.has(x.name))) {
      const parts = await partsOf(businessId, c, ids);
      for (const row of out.rows) { const p = parts.get(row.id); if (p) row.parts = [...(row.parts ?? []), ...p.filter((x) => !(row.parts ?? []).some((y) => y.kind === x.kind))]; }
    }
  }
  // A FEATURE CONFIRMED, AS A TYPED LABEL (0213, the owner's FIX2): a row read whose feature's source confirms it (defineEntity sourcesOf: the
  // broker's word, a tour) carries "confirmed", so a reply may say it only from what this read gave.
  {
    const { allContracts } = await import("../entities/registry");
    const { labelJudgment } = await import("../_core/judgmentLabels");
    const mine = new Set(kind.entities ?? []);
    for (const c of (await allContracts()).filter((x) => mine.has(x.name) && (x as { sourcesOf?: unknown }).sourcesOf)) {
      const so = (c as unknown as { sourcesOf: { facts: Record<string, { source: string }>; confirms: readonly string[] } }).sourcesOf;
      const sourceKeys = Object.values(so.facts).map((x) => x.source);
      const hit = out.rows.filter((r) => sourceKeys.some((k) => so.confirms.indexOf(String((r.fields[k] as { value?: unknown } | undefined)?.value ?? "")) >= 0));
      if (hit.length) labelJudgment("confirmed", kind.kind, hit.map((r) => r.id), hit.map((r) => r.label));
    }
    // A READ THAT FOUND NONE, AS A TYPED LABEL (FIX4 item A): a reply may say none of these only from a read that found none; a field
    // with nothing in it is not on file, never "no".
    if (!out.rows.length) labelJudgment("none", kind.kind, [], [kind.label, kind.plural, ...(kind.synonyms ?? [])]);
  }
  // A PAGE BY ROWS, NEVER BY CHARACTERS (the owner's rule 1, the desk 10-31: T28's read of 7 Gazetteer listings was cut at 3 rows by a
  // 14,000-character page, and 40620 was never read): the rows of the limit asked (50, at most 500) come whole; when more are on file, the
  // offset the next rows start at is given. The card still holds every record found.
  if (out.hasMore && out.rows.length) {
    const from = out.offset ?? 0;
    out.nextOffset = from + out.rows.length;
  }
  // THE CARD: every record found, in the order asked, each as the kind shows it. MADE ONCE, ON THE FIRST PAGE (the desk 10-28: each
  // later page read every id of the kind again and rebuilt the whole card; a copy's walk of 36's listings ran over 7.5 h against 101 s).
  // A later page (offset past 0) is its own rows: the card the first page made stays, still holding every record found, and the list
  const more = out.offset > 0;
  const ids = inNamedOrder(!more && out.hasMore ? await allIds(businessId, typed, kinds, tz) : out.rows.map((r) => r.id), (id) => id);
  // His documents this read found, by #id: an email drafted for one of them must carry it (draftTool.ts, the owner 10-24).
  if (kind.kind === "document") (await import("../_core/turnPayload")).noteDocumentsRead(ids);
  /** The records printed in the answer by code (renderRecords.ts printFound): the same rows as the card, as data beside the rows. */
  let printed: ReturnType<typeof printFound> = null;
  /** What the kind itself says of the records on this page (a rent marked doubtful). */
  let told = "";
  if (ids.length && kind.query) {
    try {
      const byId = new Map((await kind.query.facts(businessId, ids)).filter((f): f is Fact & { id: number } => typeof f.id === "number").map((f) => [f.id, f] as const));
      const ordered = ids.map((id) => byId.get(id)).filter((f): f is Fact & { id: number } => !!f);
      if (ordered.length && !more) {
        // ONE LIST CARD A KIND IN A TURN, THE LAST READ (the owner's #76, 10-21, trace 3964: the card showed all 65 San Carlos
        // listings under an answer that recommended three): a later read of the same kind, the few the answer names by their
        // ids, takes the earlier card's place (turnPayload.ts addTurnCard same).
        // What the kind says beside each row (a deal's client), read once: on the card and in the printed lines alike.
        const beside = await besideOf(kind, businessId, ordered.map((f) => f.id));
        addTurnCard(listCardOf(kind, ordered, { fields: typed.select, sortField: typed.sort?.[0]?.field, withBody, tz, nowMs, beside }) as never, `query_records:${kind.kind}`);
        // Read again from the stored rows when a write this turn changes one of them (#92).
        const q = kind.query;
        setCardRedo(`query_records:${kind.kind}`, ordered.map((f) => f.id), async () => {
          const again = new Map((await q.facts(businessId, ids)).filter((f): f is Fact & { id: number } => typeof f.id === "number").map((f) => [f.id, f] as const));
          const rows = ids.map((id) => again.get(id)).filter((f): f is Fact & { id: number } => !!f);
          return rows.length ? (listCardOf(kind, rows, { fields: typed.select, sortField: typed.sort?.[0]?.field, withBody, tz, nowMs: Date.now(), beside: await besideOf(kind, businessId, rows.map((f) => f.id)) }) as never) : null;
        });
        // EVERY LIST IS PRINTED BY CODE (plan 11-03, 2.3): the same rows the card shows, put in the answer's words (routers.ts finishTurn).
        printed = kind.quietRead ? null : printFound(businessId, kind, ordered, { fields: typed.select, sortField: typed.sort?.[0]?.field, tz, nowMs, beside });
      }
      const page = new Set(out.rows.map((r) => r.id));
      const onPage = ordered.filter((f) => page.has(f.id));
      told = kind.query.note?.(onPage) ?? "";
    } catch (e) {
      console.error(`[query_records] biz=${businessId} the card of ${kind.plural} could not be made: ${(e as Error)?.message ?? e}`);
    }
  }
  // WHAT IS WAITING FOR HIS YES ON THESE RECORDS, SAID AS WAITING (the owner's #76, 10-21, trace 3964: 900A was answered as
  // "confirmed 400A/450A" while the 450A change was held and powerAmps on file was 400). The rows hold what is on file; a change
  // held on one of them is named beside them with what it would set, never as on file.
  let waiting: Waiting | "unread" = [];
  try { waiting = await heldOnRows(businessId, kind, out.rows.map((r) => r.id), kinds); }
  catch (e) { optionalRead("the changes waiting for the user's yes on these records", e); waiting = "unread"; }
  const partial = await partialOf(kind, businessId);
  // THE RESULT IS DATA (plan 11-03, 2.3; MASTER (2)): the rows, the list printed by code, what waits for his yes, whether every file is in,
  // and what the kind says of the rows. No sentence to Claude.
  return { text: readResult(printed ? printedText({ ...printed, noun: { one: kind.label, many: kind.plural } }) : "", {
    ...out,
    ...(printed ? { printed: { kind: printed.kind, ids: printed.ids } } : {}),
    ...(waiting === "unread" ? { waitingUnread: true } : waiting.length ? { waiting } : {}),
    ...(partial ? { partial } : {}),
    ...(told ? { kindSays: told } : {}),
  }) };
}

// ── The function the model sees ──────────────────────────────────────────────────────────────────────────────────────────

const VALUE = z.union([z.number(), z.string(), z.boolean(), z.array(z.union([z.number(), z.string()])), z.object({ period: z.enum(PERIODS) })]);
const CONDITION = z.object({
  field: z.string().describe("A field of the kind (describe lists them), or a path across a link: propertyId.address, client_search:clientContactId.sizeMinSf"),
  op: z.enum(OPS),
  value: VALUE.optional().describe("Of the field's type: a figure, a day YYYY-MM-DD (his day), or a month YYYY-MM when he said a month, or { period } when he named today, tomorrow, yesterday, this week, next week or last week (its days are worked out in his zone) (compared as its days: lte through its last, gte from its first, eq within it), true or false, a choice; [low, high] for between; a list for in and not_in (none of them, across a link too)"),
  unit: z.string().optional().describe("The figure's unit, when it has one: the field's own; another is refused, never converted"),
  basis: z.string().optional().describe("A money figure's basis (nnn, gross)"),
});

/** A kind's views, each with what it shows and what it takes: said by describe (#48: 12,000 characters every round before). Pure. */
export function viewsSaid(k: RecordKind): Array<{ view: string; shows: string; targetId?: true; viewArgs?: string[]; narrowedByWhere?: true }> {
  return Object.entries(k.views ?? {}).map(([n, v]) => ({ view: n, shows: v.describe, ...(v.one ? { targetId: true as const } : {}), ...(v.form ? { viewArgs: Object.keys(v.form) } : {}), ...(v.filtered ? { narrowedByWhere: true as const } : {}) }));
}

/** The function the model sees, from the kinds this account has. */
export function queryRecordsSpec(kinds: RecordKind[]) {
  const readable = kinds.filter((k) => k.entities?.length);
  // Each kind's views by name up front; what each one is and takes comes back with describe (viewsSaid, #48).
  const lines = readable.map((k) => {
    const views = Object.keys(k.views ?? {}).join(", ");
    return `${k.kind} (${k.plural}${k.synonyms.length ? `; also: ${k.synonyms.slice(0, 3).join(", ")}` : ""})${views ? `. Views: ${views}` : ""}${k.readSaid ? `. ${k.readSaid}` : ""}${k.kind === "market_listing" ? ` ${LISTING_READ_SAID}` : ""}`;
  });
  const description = [
    // The job line, generated from its declaration (item 2.11, router/loopTools.ts); the lines after it are formats' only statements,
    // kept and counted (DECISIONS 1cr, tagged 2.1).
    toolDescription(LOOP_TOOLS.query_records),
    "One kind per call. Every count, total, average, range or group figure you say comes from aggregate. A list whose hasMore is true is partial: say so, and run the aggregate for the figure.",
    "describe true returns the kind's fields: each with its type, unit, choices and how many records hold it, the fields he added too, and its views, each with what it shows and takes. where: every condition must hold; anyOf: any one group. A condition that does not fit the field's type or unit turns the whole call back, each reason named. A day is his day, YYYY-MM-DD. For each field filtered or sorted on, how many records hold no value is returned as unknown.",
    "select: the fields on each row; with none, each row carries every field of its kind it holds a value for (its whole record: a field a row does not carry holds no value on it); a select reads only those fields, and noneHold names any no row holds. sort: [{field, dir}]; without it, the kind's own day, newest first. limit: rows at a time (50, at most 500); total and hasMore are returned. offset: the row to start from (from 0); for the next rows pass the nextOffset the answer gives, never a count of your own. aggregate: count, or sum, avg, min, max of a figure; groupBy a field; grain day, week, month, quarter, year, day_of_week or hour_of_day for a day field. includeClosed: also what the kind leaves out until asked (a deal book's won, lost, ended and archived deals); pass it true when he asks about every one (each deal's stage, all his deals). view: a kind's named view, listed with it.",
    ...lines,
  ].join("\n");
  return {
    type: "function" as const,
    function: {
      name: QUERY_RECORDS,
      description,
      parameters: toolSchemaOf(z.object({
        kind: z.enum(readable.map((k) => k.kind) as [string, ...string[]]),
        describe: z.boolean().optional(),
        select: z.array(z.string()).optional(),
        where: z.array(CONDITION).optional(),
        anyOf: z.array(z.array(CONDITION)).optional(),
        ids: z.array(z.number()).optional(),
        sort: z.array(z.object({ field: z.string(), dir: z.enum(["asc", "desc"]).optional() })).optional(),
        limit: z.number().optional(),
        offset: z.number().optional().describe("The row to start from, from 0: the next rows of an answer given in part"),
        aggregate: z.object({
          measure: z.enum(["count", "sum", "avg", "min", "max"]),
          field: z.string().optional(),
          groupBy: z.string().optional(),
          grain: z.enum(["day", "week", "month", "quarter", "year", "day_of_week", "hour_of_day"]).optional(),
        }).optional(),
        includeClosed: z.boolean().optional(),
        includeUnknown: z.boolean().optional(),
        withBody: z.boolean().optional(),
        view: z.string().optional(),
        targetId: z.union([z.number(), z.string()]).optional(),
        viewArgs: z.object({}).passthrough().optional(),
      }), { strict: false }).parameters,
    },
  };
}
