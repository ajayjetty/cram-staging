/**
 * THE RANKING KEPT WITH THE SEARCH, AND WHAT CHANGED (New feature 45).
 *
 * The realtor, 09-30: "Update the client requirements, reevaluate the available options, and
 * tell me what changed from your original recommendations." Nothing could: a ranking lived in
 * the reply and nowhere else, so the comparison was Claude's memory of a message.
 *
 * Every ranking is now kept with its client's search: the rows shown in their order, every
 * listing that fit, the needs as they were read back, the files and the time. When the search
 * is ranked again, code compares the two from the records and says, as facts: which listings
 * dropped out and why (the need that now fails, by the scorer's own reason), which are new,
 * which moved, and which stayed. Claude writes the answer from those facts.
 *
 * Kept in its own table, one row per search (searchRankings, G3.11), written by its store only: until 10-17 it was a notes
 * row whose body was our own JSON. Typed since 0047: the needs, the rules and every fit are typed lists, and each row shown
 * a row of its own (searchRankingRows), written with the ranking in one transaction. No model call.
 */
import { sameValue } from "../../../shared/sameValue";
import { inOneTransaction } from "../../tenant";
import { SEARCH_RANKING_ROW_STORE, SEARCH_RANKING_STORE } from "./entities";
import { nullsStated } from "../../entities/stated";
import { convKey, persistConversationState, registerConversationState } from "../../conversationState";

/**
 * How many listings that fit a ranking kept before 10-17 held at most (every one is kept now; rule 1). A ranking kept with
 * exactly this many may have held only the first of them, so a listing not in it is said as not among the first that many.
 */
const OLD_KEPT = 200;

export type KeptRanking = {
  /** When it was ranked, ISO. */
  at: string;
  /** The export or exports it was ranked from, as the reply named them. */
  files: string;
  /** The needs as they were read back then: "size 15,000 to 30,000 sq ft (must)". */
  needs: string[];
  /** How many listings were read. */
  /** Listings read for the ranking; null when the ranking kept no count (Rule 4: never read as 0). */
  evaluated: number | null;
  /** The rows shown, in order: the address, how it was shown, and its facts. */
  rows: Array<{ address: string; label: string; facts: string; /** The listing on the market it is, by #id (migration 0077). */ listingId?: number;
    /** Its space leased or gone after it was shown (spaceGone.ts marks the row; read here, never written back by keepRows). */ goneAs?: string; goneOn?: string | null }>;
  /**
   * The place rules, the things ruled out by name and the kinds of space, as read back. Kept
   * apart from `needs` so a ranking kept before these were (10-01) is told from one with none.
   */
  rules?: string[];
  /** Every listing that fit, in order, by address: every one (a ranking kept before 10-17: the first OLD_KEPT). */
  fit: string[];
  /** The reports it was ranked from, by upload id, and the day the newest is as of (0198, build-1031 W5); none before 0198. */
  fromDocumentIds?: number[];
  sourceAsOf?: string | null;
};

/** The ranking kept for a search, read through its store; null when none is kept. A failed read is thrown, never "none". */
export async function readKept(businessId: number, searchId: number): Promise<KeptRanking | null> {
  const found = await SEARCH_RANKING_STORE.find(businessId, { searchId: [searchId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  // The current one: not replaced by a newer ranking (0125). The earlier ones stand beside it, marked.
  const p = found.filter((r) => r.facts.supersededAt == null).sort((a, b) => b.id - a.id)[0];
  if (!p) return null;
  await rememberShortlistSource(businessId, [p.id]);
  const f = p.facts;
  const shown = await SEARCH_RANKING_ROW_STORE.find(businessId, { rankingId: [p.id] });
  if (!Array.isArray(shown)) throw new Error(shown.refused);
  const rows = shown.sort((a, b) => Number(a.facts.position) - Number(b.facts.position))
    .map((r) => ({ address: String(r.facts.address), label: String(r.facts.label ?? ""), facts: String(r.facts.facts ?? ""), ...(typeof r.facts.listingId === "number" ? { listingId: r.facts.listingId } : {}),
      ...(r.facts.goneAs ? { goneAs: String(r.facts.goneAs), goneOn: r.facts.goneOn == null ? null : String(r.facts.goneOn) } : {}) }));
  // The reports it was ranked from, with the day they are as of (W5): every reader says "from <reports>, as of <day>".
  const asOf = f.sourceAsOf == null ? null : String(f.sourceAsOf).slice(0, 10);
  const asOfSaid = asOf ? new Date(`${asOf}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null;
  return {
    at: String(f.rankedAt), files: `${String(f.files ?? "")}${asOfSaid ? `, as of ${asOfSaid}` : ""}`, needs: (f.needs as string[]) ?? [], evaluated: f.evaluated != null ? Number(f.evaluated) : null,
    rows, ...(f.rules ? { rules: f.rules as string[] } : {}), fit: (f.fit as string[]) ?? [],
    ...(Array.isArray(f.fromDocumentIds) ? { fromDocumentIds: f.fromDocumentIds as number[], sourceAsOf: asOf } : {}),
  };
}

/** A row shown as its row's facts: words shown as none are none. Pure. */
const rowFacts = (r: KeptRanking["rows"][number]): Record<string, unknown> => ({
  address: r.address, label: r.label.trim() ? r.label : null, facts: r.facts.trim() ? r.facts : null, listingId: r.listingId ?? null,
  // A row put on a shortlist while its space is already marked gone carries the mark (10-23). Only when set: keepRows clears every
  // none it is given, so a row marked later by markSpaceGone keeps its mark when the shortlist is written again.
  ...(r.goneAs ? { goneAs: r.goneAs, goneOn: r.goneOn ?? null } : {}),
});

/**
 * The rows shown, kept under the ranking in their order (0047): the row of each place written over where it differs, a new
 * place a new row after the last place ever used, a row past the new ones marked taken off (never deleted). Each through
 * its store, in the ranking's transaction; a refused write is thrown, for the ranking to say.
 */
async function keepRows(businessId: number, rankingId: number, rows: KeptRanking["rows"]): Promise<void> {
  const every = await SEARCH_RANKING_ROW_STORE.find(businessId, { rankingId: [rankingId] }, { withRemoved: true });
  if (!Array.isArray(every)) throw new Error(every.refused);
  const current = every.filter((p) => p.bookkeeping.removedAt == null).sort((a, b) => Number(a.facts.position) - Number(b.facts.position));
  let next = every.reduce((m, p) => Math.max(m, Number(p.facts.position) + 1), 0);
  const ctx = { op: "ranked" };
  for (let i = 0; i < rows.length; i++) {
    const want = rowFacts(rows[i]);
    const had = current[i];
    const moved = had ? Object.fromEntries(Object.entries(want).filter(([k, v]) => !sameValue(had.facts[k] ?? null, v))) : null;
    const w = !had
      ? await SEARCH_RANKING_ROW_STORE.create(businessId, { rankingId, position: next++, ...Object.fromEntries(Object.entries(want).filter(([, v]) => v != null)) }, ctx)
      : Object.keys(moved!).length ? await SEARCH_RANKING_ROW_STORE.update(businessId, had.id, moved!, { ...ctx, clear: nullsStated(moved!) }) : null;
    if (w && !w.ok) throw new Error(w.refused);
  }
  for (const gone of current.slice(rows.length)) {
    const w = await SEARCH_RANKING_ROW_STORE.remove(businessId, gone.id, ctx);
    if (!w.ok) throw new Error(w.refused);
  }
}

/**
 * THE NEWEST RANKING, A RANKING OF ITS OWN (the desk's F7/06, 10-22: the new shortlist was written over the old one's rows): a new
 * ranking row with rows of its own, through its store; the one before is marked replaced (supersededAt, supersededById), it and its
 * rows kept exactly as they were (rule 5). A refusal or a failed write is thrown, for the ranking to say.
 */
export async function saveKept(businessId: number, searchId: number, ranking: KeptRanking): Promise<void> {
  const facts = { rankedAt: ranking.at, files: ranking.files, evaluated: ranking.evaluated, needs: ranking.needs, fit: ranking.fit,
    ...(ranking.fromDocumentIds?.length ? { fromDocumentIds: ranking.fromDocumentIds, sourceAsOf: ranking.sourceAsOf ?? null } : {}) };
  await inOneTransaction(businessId, async () => {
    const found = await SEARCH_RANKING_STORE.find(businessId, { searchId: [searchId] });
    if (!Array.isArray(found)) throw new Error(found.refused);
    const current = found.filter((r) => r.facts.supersededAt == null);
    // Marked first: one current ranking per search (the index of 0125).
    const at = new Date().toISOString();
    for (const was of current) {
      const m = await SEARCH_RANKING_STORE.update(businessId, was.id, { supersededAt: at }, { op: "superseded" });
      if (!m.ok) throw new Error(m.refused);
    }
    const w = await SEARCH_RANKING_STORE.create(businessId, { searchId, ...facts, ...(ranking.rules ? { rules: ranking.rules } : {}) }, { op: "ranked" });
    if (!w.ok) throw new Error(w.refused);
    for (const was of current) {
      const m = await SEARCH_RANKING_STORE.update(businessId, was.id, { supersededById: w.id }, { op: "superseded" });
      if (!m.ok) throw new Error(m.refused);
    }
    await keepRows(businessId, w.id, ranking.rows);
    await rememberShortlistSource(businessId, [w.id]);
  });
}

// ── The client's reactions (0185, feature lane feature 1) ────────────────────────────────────────

/** A reaction the client gave to a listing as it was shown on one of their shortlists, as its row keeps it. */
export type ShortlistReaction = { rowId: number; rankingId: number; listingId: number | null; address: string; reaction: "like" | "pass"; note: string | null; at: string; via: "chat" | "page" };

/**
 * EVERY REACTION THE CLIENT GAVE ON ANY SHORTLIST OF THIS SEARCH, the newest per listing (by its #id, else its address), newest first:
 * read from the rows shown of every ranking of the search, the replaced ones too (their rows are kept as they were). Throws on a refused read.
 */
export async function reactionsOf(businessId: number, searchId: number): Promise<ShortlistReaction[]> {
  const rankings = await SEARCH_RANKING_STORE.find(businessId, { searchId: [searchId] });
  if (!Array.isArray(rankings)) throw new Error(rankings.refused);
  if (!rankings.length) return [];
  const rows = await SEARCH_RANKING_ROW_STORE.find(businessId, { rankingId: rankings.map((r) => r.id) }, { withRemoved: true });
  if (!Array.isArray(rows)) throw new Error(rows.refused);
  const all = rows.filter((r) => r.facts.reaction === "like" || r.facts.reaction === "pass").map((r): ShortlistReaction => ({
    rowId: r.id, rankingId: Number(r.facts.rankingId), listingId: typeof r.facts.listingId === "number" ? r.facts.listingId : null, address: String(r.facts.address),
    reaction: r.facts.reaction as "like" | "pass", note: typeof r.facts.reactionNote === "string" && r.facts.reactionNote.trim() ? r.facts.reactionNote : null,
    at: String(r.facts.reactedAt ?? ""), via: r.facts.reactionVia === "page" ? "page" : "chat",
  })).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.rowId - a.rowId);
  const seen = new Set<string>();
  return all.filter((r) => { const k = r.listingId != null ? `#${r.listingId}` : r.address.trim().toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * THE CLIENT'S REACTION TO ONE LISTING, KEPT ON THE ROW IT WAS SHOWN IN: the current shortlist's row of that listing, else the newest earlier
 * shortlist that showed it. Through the row's store (its line on the record of changes). null when no shortlist of this search showed it.
 */
export async function keepReaction(
  businessId: number, searchId: number,
  r: { listingId?: number | null; address?: string | null; reaction: "like" | "pass"; note?: string | null; via: "chat" | "page" },
): Promise<{ address: string; position: number; current: boolean } | null> {
  const rankings = await SEARCH_RANKING_STORE.find(businessId, { searchId: [searchId] });
  if (!Array.isArray(rankings)) throw new Error(rankings.refused);
  // The current shortlist first, then the earlier ones, newest first.
  const order = rankings.sort((a, b) => Number(a.facts.supersededAt != null) - Number(b.facts.supersededAt != null) || b.id - a.id);
  for (const k of order) {
    const rows = await SEARCH_RANKING_ROW_STORE.find(businessId, { rankingId: [k.id] });
    if (!Array.isArray(rows)) throw new Error(rows.refused);
    const row = rows.find((x) => (r.listingId != null && x.facts.listingId === r.listingId) || (r.listingId == null && !!r.address && sameAddress(String(x.facts.address), r.address)));
    if (!row) continue;
    const note = r.note?.trim() ? r.note.trim() : null;
    const w = await SEARCH_RANKING_ROW_STORE.update(businessId, row.id, { reaction: r.reaction, reactionNote: note, reactedAt: new Date().toISOString(), reactionVia: r.via },
      { op: "reacted", ...(note == null ? { clear: ["reactionNote"] } : {}) });
    if (!w.ok) throw new Error(w.refused);
    const shown = rows.filter((x) => x.bookkeeping.removedAt == null).sort((a, b) => Number(a.facts.position) - Number(b.facts.position));
    return { address: String(row.facts.address), position: shown.findIndex((x) => x.id === row.id) + 1, current: k.facts.supersededAt == null };
  }
  return null;
}

/** A reaction as a line names it: "they passed on it Oct 24: "too small"". Pure. */
export function reactionWords(r: Pick<ShortlistReaction, "reaction" | "note" | "at" | "via">, tz: string): string {
  const day = r.at ? new Date(r.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }) : "";
  return `they ${r.reaction === "like" ? "liked" : "passed on"} it${day ? ` ${day}` : ""}${r.via === "page" ? " on their page" : ""}${r.note ? `: "${r.note}"` : ""}`;
}

const sameAddress = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const whenSaid = (iso: string, tz: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz });

/**
 * WHAT CHANGED BETWEEN TWO RANKINGS OF ONE SEARCH, as facts for Claude to say. Pure.
 *
 * `ruledOutNow`: the scorer's own reason for each listing it ruled out this time, by address.
 * `inFilesNow`: every address read this time, to tell "ruled out" from "no longer in the file".
 * "" when the needs and the rows shown are the same.
 */
export function whatChanged(
  before: KeptRanking,
  now: KeptRanking,
  ruledOutNow: Map<string, string>,
  inFilesNow: Set<string>,
  tz: string,
): string {
  const was = before.rows.map((r) => r.address);
  const is = now.rows.map((r) => r.address);
  const at = (xs: string[], a: string) => xs.findIndex((x) => sameAddress(x, a));
  const find = <T,>(m: Map<string, T>, a: string): T | undefined => { for (const [k, v] of Array.from(m)) if (sameAddress(k, a)) return v; return undefined; };
  const inSet = (s: Set<string>, a: string) => Array.from(s).some((x) => sameAddress(x, a));

  // A place rule, an exclusion or a kind is a need too: after "within 5 miles of San Mateo" was
  // added, this said "The needs are the same" above the listings that rule had dropped (found
  // by review, 10-01). Compared only against a ranking that kept them.
  const rulesKept = Array.isArray(before.rules);
  const wasNeeds = [...before.needs, ...(before.rules ?? [])];
  const isNeeds = [...now.needs, ...(rulesKept ? now.rules ?? [] : [])];
  const needsGone = wasNeeds.filter((n) => !isNeeds.includes(n)); // parse-only: membership in a typed list, our own keys or ids
  const needsNew = isNeeds.filter((n) => !wasNeeds.includes(n)); // parse-only: membership in a typed list, our own keys or ids
  const sameRows = was.length === is.length && was.every((a, i) => sameAddress(a, is[i]));
  if (sameRows && !needsGone.length && !needsNew.length) return "";

  const dropped = before.rows.filter((r) => at(is, r.address) < 0).map((r) => {
    const rank = at(was, r.address) + 1;
    const why = find(ruledOutNow, r.address);
    const stillFits = now.fit.findIndex((x) => sameAddress(x, r.address));
    const reason = why ? why
      : stillFits >= 0 ? `it still fits and is now #${stillFits + 1}, below the ${is.length} shown`
        : !inSet(inFilesNow, r.address) ? `it is not in ${now.files}`
          : "it no longer ranks among those that fit";
    return `${r.label} (was #${rank}): ${reason}`;
  });
  const added = now.rows.filter((r) => at(was, r.address) < 0).map((r) => {
    const fitBefore = before.fit.findIndex((x) => sameAddress(x, r.address));
    return `${r.label} (#${at(is, r.address) + 1})${fitBefore >= 0 ? `, was #${fitBefore + 1} and not shown` : before.fit.length === OLD_KEPT ? `, not among the first ${OLD_KEPT} that fit before` : ", not among those that fit before"}`;
  });
  const moved: string[] = [];
  const stayed: string[] = [];
  for (const r of now.rows) {
    const then = at(was, r.address), today = at(is, r.address);
    if (then < 0) continue;
    if (then === today) stayed.push(`${r.label} (#${today + 1})`);
    else moved.push(`${r.label} ${today < then ? "up" : "down"} from #${then + 1} to #${today + 1}`);
  }

  const lines = [`What changed since the ranking of ${whenSaid(before.at, tz)} (${before.rows.length} shown then, from ${before.files}; ${now.rows.length} shown now, from ${now.files}):`];
  if (needsGone.length || needsNew.length) {
    lines.push(`- The needs: ${[needsNew.length ? `now ${needsNew.join("; ")}` : "", needsGone.length ? `before ${needsGone.join("; ")}` : ""].filter(Boolean).join(". ")}.`);
  } else lines.push(rulesKept || !(now.rules ?? []).length
    ? "- The needs are the same."
    : "- The needs read back are the same. The place rules, the things ruled out and the kinds were not kept with that ranking, so a change in those is not compared here.");
  lines.push(dropped.length ? `- Dropped out: ${dropped.join(". ")}.` : "- Dropped out: none.");
  lines.push(added.length ? `- New: ${added.join("; ")}.` : "- New: none.");
  if (moved.length) lines.push(`- Moved: ${moved.join("; ")}.`);
  lines.push(stayed.length ? `- Stayed where they were: ${stayed.join("; ")}.` : "- Stayed where they were: none.");
  return lines.join("\n");
}

// ── The report a shortlist's spaces are read from (build-1031 Rule 6, the desk 10-30) ─────────────────────────────────────────

/**
 * WHICH REPORT A SHORTLIST'S SPACES ARE READ FROM, DECIDED BY CODE (build-1031 Rule 6): each ranking made or read in this conversation
 * names, for each space on it, the reports it was ranked from (fromDocumentIds). A later read of his listings that holds only such spaces
 * is read from those reports (the listing contract's readingsByFile.pinnedBy), and names only them; a read with any other space is not
 * pinned. A ranking kept before 0198 names no report, so its spaces are never pinned. Kept per conversation, as "those" is.
 */
type ShortlistSources = Record<string, number[]>;
const shortlistSources = new Map<string, ShortlistSources>();
registerConversationState({
  key: "shortlistSource",
  load: (businessId, thread, value) => {
    const k = convKey(businessId, thread);
    if (value && typeof value === "object") shortlistSources.set(k, value as ShortlistSources); else shortlistSources.delete(k);
  },
  forget: (businessId, thread) => {
    if (thread === -1) { for (const k of Array.from(shortlistSources.keys())) if (k.startsWith(`${businessId}:`)) shortlistSources.delete(k); }
    else shortlistSources.delete(convKey(businessId, thread));
  },
});

/** Remembers these rankings' spaces with the reports each ranking kept; a later ranking's report is the one for a space on both. */
export async function rememberShortlistSource(businessId: number, rankingIds: number[]): Promise<void> {
  if (!rankingIds.length) return;
  const { getDb } = await import("../../db");
  const { and, eq } = await import("drizzle-orm");
  const { inList } = await import("../../inList");
  const { searchRankings } = await import("../../../drizzle/schema");
  const db = (await getDb())!;
  const kept = await db.select({ id: searchRankings.id, docs: searchRankings.fromDocumentIds }).from(searchRankings)
    .where(and(eq(searchRankings.businessId, businessId), inList(searchRankings.id, rankingIds)));
  // The rows each ranking showed, through the row's own store (2.10 B, searches): rows taken off are not read.
  const { rowsOf } = await import("../../entities/store");
  const { SEARCH_RANKING_ROW } = await import("./entities/searchRanking");
  const shown = await rowsOf<{ rankingId: number; listingId: number | null }>(SEARCH_RANKING_ROW, businessId, { rankingId: rankingIds });
  const k = convKey(businessId);
  const now: ShortlistSources = { ...(shortlistSources.get(k) ?? {}) };
  for (const r of kept.slice().sort((a, b) => a.id - b.id)) {
    if (!r.docs?.length) continue;
    for (const s of shown) if (s.rankingId === r.id && s.listingId != null) now[String(s.listingId)] = r.docs;
  }
  shortlistSources.set(k, now);
  persistConversationState(businessId, "shortlistSource", now);
}

/** The reports each of these spaces is read from, when every one is a space of a shortlist made or read in this conversation; else null. */
export async function shortlistSourceOf(businessId: number, ids: number[]): Promise<Map<number, number[]> | null> {
  const m = shortlistSources.get(convKey(businessId));
  if (!m || !ids.length || !ids.every((id) => m[String(id)]?.length)) return null;
  return new Map(ids.map((id) => [id, m[String(id)]] as const));
}
