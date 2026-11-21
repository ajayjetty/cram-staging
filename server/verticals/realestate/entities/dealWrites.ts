import { safeZone } from "../../../timezone";
/**
 * THE DEAL DESCRIPTIONS' OWN READS AND WRITES (deals rebuilt on the descriptions, 10-18).
 *
 * The small pieces every deal operation and view shares: one deal row read by its #id, the deals on one listing, who is on a
 * deal, its rounds, and one write of a deal's facts through the store of its own contract (a listing's, or another deal's),
 * logged there once. Written fresh on the contracts and the drizzle schema; nothing here calls the deal tools that came
 * before. Every read that fails throws (never "none"); every write refused is thrown as RefusedWrite in his words.
 */
import { isWonStage, stageLabel } from "../../../../shared/dealStage";
import { and, desc, eq, inArray } from "drizzle-orm";
import { inList } from "../../../inList";
import { getDb } from "../../../db";
import { closingRecords, customers, dealParties, deals, dealTerms, properties, recordChanges } from "../../../../drizzle/schema";
import { forClaude } from "../../../whichOne";
import { rowOfProjection } from "../../../records/doors";
import type { RecordRow } from "../../../records/types";
import { RefusedWrite, rowOf, rowsOf, type EntityStore, type UpdateCtx } from "../../../entities/store";
import type { EntityContract, Projection } from "../../../entities/defineEntity";
import { LISTING } from "./listing";
import { DEAL, dealInBook, dealOpen } from "./deal";
import { DEAL_PARTY } from "./dealParty";
import { PROPERTY } from "./property";
import { CLOSING } from "./closing";
import { CONTACT } from "../../../entities/horizontal/contact";
import { TERMS_ROUND } from "./termsRound";
import { DEAL_STORE, LISTING_STORE, TERMS_STORE } from "./index";
import { DEFAULT_SIDE, LISTING_KINDS, LISTING_ROLES, OPPOSITE_SIDE, STAGES, type DealKind, type DealSide, type ListingKind } from "./vocabularies";
import type { StageTrack } from "../dealStages";
import { dealUpdateWithTrack, withTrack, withTracks, type Tracked } from "../dealTrackStore";
import { nullsStated } from "../../../entities/stated";

export type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
export async function db(): Promise<Db> {
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  return d;
}

/** One deal row as kept, with the columns the operations read beside its facts, and its stage list (dealTrackStore.ts). */
export type DealRec = Tracked<typeof deals.$inferSelect>;

export const isListingKind = (kind: string): kind is ListingKind => (LISTING_KINDS as readonly string[]).indexOf(kind) >= 0;
/** The contract of a deal of this kind, and its store. */
export const contractOfKind = (kind: string): EntityContract => (isListingKind(kind) ? LISTING : DEAL) as unknown as EntityContract;
export const storeOfKind = (kind: string): EntityStore => (isListingKind(kind) ? LISTING_STORE : DEAL_STORE);
/** A deal's stage in his words, by the one label map (L29, shared/dealStage.ts STAGE_LABEL), lower case for a sentence. */
export const stageSaid = (kind: string, stage: unknown): string => stageLabel(kind, String(stage ?? "")).toLowerCase();
/** "under_contract" said as "under contract": our own key as words. */
export const said = (v: unknown): string => String(v ?? "").split("_").join(" ");
export const stagesOf = (kind: string): readonly string[] => STAGES[kind as DealKind] ?? [];

/** One deal of this business by its #id, archived or not; null when it has none by that id. */
export async function dealRec(businessId: number, id: number): Promise<DealRec | null> {
  // Through the contract that covers it: a listing's, or the deal's for every other kind.
  const d = (await rowOf<typeof deals.$inferSelect>(DEAL, businessId, id)) ?? (await rowOf<typeof deals.$inferSelect>(LISTING, businessId, id));
  return withTrack(businessId, d ?? undefined);
}

/** A deal as the doors hand it out, read through its own contract's store. */
export async function dealRow(businessId: number, id: number, kind: string): Promise<RecordRow> {
  const c = contractOfKind(kind);
  const p = await storeOfKind(kind).get(businessId, id);
  if (!p) throw new RefusedWrite("That deal is not on file. Nothing was changed.");
  return rowOfProjection(c, p);
}

/**
 * THE ONE WRITE OF A DEAL (item 2.8 section 10; owner, MASTER "11-03 night, 7"): every door that changes a deal on file writes it here.
 * Its facts by name (`patch`) and its bookkeeping beside them (`columns`: when it closed, its stage list, who has it, its marks) go
 * through the store of the contract the deal is left as: a kind changed into a listing is the listing's, one changed out of a
 * listing the other deals'. A deal that is no listing keeps empty notes as none, and a listing's own fact given for it is refused
 * by name (G3.1). `undo`: "his" keeps what the columns were on the line, so his "undo" puts them back; "none" keeps nothing to undo,
 * for a write that is not his change (a touch, a showing followed, who has it), so his "undo" never reaches it. `domain`: a door that
 * may write the facts the update form leaves to it. A refusal is thrown in his words.
 */
export async function writeDeal(businessId: number, d: DealRec, patch: Record<string, unknown>, op: string,
  extra: { undo: "his" | "none"; domain: boolean; columns?: Record<string, unknown>; said?: string; kind?: string }): Promise<Projection> {
  const kind = extra.kind ?? d.kind;
  const listing = LISTING.covers({ ...d, ...patch, kind } as never);
  if (!listing) {
    // His notes are words on another deal (deal.ts): none left is none kept.
    if (typeof patch.notes === "string" && !patch.notes.trim()) patch = { ...patch, notes: null };
    // A LISTING'S OWN FACT IS NO FACT OF ANOTHER DEAL (G3.1): refused by name, never kept beside the facts as bookkeeping.
    const theirs = Object.keys(patch).filter((k) => LISTING.fieldByKey[k] && !DEAL.fieldByKey[k] && patch[k] != null);
    if (theirs.length) throw new RefusedWrite(`Nothing was changed: ${theirs.map((k) => LISTING.fieldLabel(LISTING.fieldByKey[k])).join(", ")} ${theirs.length === 1 ? "is a listing's" : "are a listing's"}, and **${d.title}** is a ${String(kind).split("_").join(" ")} deal.`);
  }
  const columns = extra.columns ?? {};
  const was: Record<string, unknown> = {};
  for (const k of Object.keys(columns)) was[k] = (d as Record<string, unknown>)[k] ?? null;
  const ctx: UpdateCtx = { domain: extra.domain, op, said: extra.said,
    ...(Object.keys(columns).length ? { columns, ...(extra.undo === "his" ? { undoState: { columns: was } } : {}) } : {}) };
  const w = await dealUpdateWithTrack(listing ? LISTING_STORE : DEAL_STORE, businessId, d.id, patch, { ...ctx, clear: nullsStated(patch) });
  if (!w.ok) throw new RefusedWrite(w.refused);
  return w.after;
}

/**
 * THE DEAL'S OWN LIST OF STEPS WRITTEN (dealStages.ts StageTrack, the deals.stageTrack column): its bookkeeping beside the
 * facts, through the deal's own store as a domain operation, logged with what it was so "undo" puts it back.
 */
export async function trackWrite(businessId: number, d: DealRec, track: StageTrack, op: string, said?: string): Promise<void> {
  await writeDeal(businessId, d, {}, op, { undo: "his", domain: true, columns: { stageTrack: track }, said });
}

/** The listing's key the held messages to its companies are kept under: its kind, its building and its suite. Pure. */
export const listingKey = (d: Pick<DealRec, "kind" | "propertyId" | "suite" | "id">): string => `${d.kind}|${d.propertyId ?? `d${d.id}`}|${suiteKey(d.suite)}`;

/** The suite as a key: the same suite written two ways is one ("Suite 200", "suite 200 "); none is the whole building. */
const suiteKey = (s: string | null | undefined): string => String(s ?? "").trim().split(" ").filter(Boolean).join(" ").toLowerCase();

/** Every deal on the same listing as this one (same kind, building and suite), itself included, archived ones out, oldest first. */
export async function dealsOnListing(businessId: number, d: DealRec): Promise<DealRec[]> {
  if (!isListingKind(d.kind) || d.propertyId == null) return [d];
  const rows = (await rowsOf<typeof deals.$inferSelect>(LISTING, businessId, { kind: [d.kind], propertyId: [d.propertyId] })).sort((a, b) => a.id - b.id);
  return withTracks(businessId, rows.filter((r) => dealInBook(r) && suiteKey(r.suite) === suiteKey(d.suite)));
}

/** Who is on a deal now (not taken off), with each person's name, email and number. */
export type PartyRec = { id: number; dealId: number; contactId: number; role: string; isPrimary: boolean | null; note: string | null; name: string | null; email: string | null; phone: string | null };
export async function partiesOf(businessId: number, dealIds: number[]): Promise<PartyRec[]> {
  if (!dealIds.length) return [];
  // The links through the party contract (none taken off), the names through the contact's, joined here; oldest link first.
  const links = (await rowsOf<typeof dealParties.$inferSelect>(DEAL_PARTY, businessId, { dealId: dealIds })).sort((a, b) => a.id - b.id);
  if (!links.length) return [];
  const people = await rowsOf<typeof customers.$inferSelect>(CONTACT, businessId, {}, { where: [inList(customers.id, Array.from(new Set(links.map((l) => l.contactId))))] });
  const byId = new Map(people.map((c) => [c.id, c]));
  // THE LISTING'S BROKER AS THE LISTING PRINTS THEM (RC1, the owner 10-23: Kestrel's <a listing broker> is 650-555-2301, Marlow Law's
  // 650-555-2500, one email): on a deal on a listing on the market, the listing's own contact (listings.contactId) is said with the number
  // and email that listing prints, read from the listing by the deal's #id; their contact's own where it prints none.
  const { listings: listingsTable } = await import("../../../../drizzle/schema");
  const db = await (await import("../../../db")).getDb();
  const onListing = db ? await db.select({ dealId: deals.id, contactId: listingsTable.contactId, phone: listingsTable.contactPhone, email: listingsTable.contactEmail })
    .from(deals).innerJoin(listingsTable, eq(listingsTable.id, deals.marketListingId))
    .where(and(eq(deals.businessId, businessId), inList(deals.id, dealIds), eq(listingsTable.businessId, businessId))) : [];
  const printed = new Map(onListing.filter((x) => x.contactId != null).map((x) => [`${x.dealId}:${x.contactId}`, x] as const));
  return links.map((l) => {
    const c = byId.get(l.contactId);
    const p = printed.get(`${l.dealId}:${l.contactId}`);
    return { id: l.id, dealId: l.dealId, contactId: l.contactId, role: l.role, isPrimary: l.isPrimary, note: l.note, name: c?.name ?? null,
      email: (p?.email ?? "").trim() || c?.email || null, phone: (p?.phone ?? "").trim() || c?.phone || null };
  });
}

/**
 * THE LISTING'S OWN DEAL: the oldest deal on the listing with no company across the table on it (no tenant on a lease
 * listing, no buyer on a sale). Every other deal on it is a company's. Null when every deal on it has a company.
 */
export async function listingOwnDeal(businessId: number, onListing: DealRec[]): Promise<DealRec | null> {
  const first = onListing[0];
  if (!first || !isListingKind(first.kind)) return null;
  const other = LISTING_ROLES[first.kind].other;
  const people = await partiesOf(businessId, onListing.map((x) => x.id));
  return onListing.find((x) => !people.some((p) => p.dealId === x.id && p.role === other)) ?? null;
}

/**
 * A SIGNING THAT STANDS OVER THIS DEAL: on a listing, another company's deal on the same listing marked closed (won) on or
 * after the day this one opened. A suite has one signing; a deal under it is not closed, reopened or re-kinded while it
 * stands. Null when none stands (or the deal is no listing's).
 */
export async function signingOver(businessId: number, d: DealRec): Promise<DealRec | null> {
  if (!isListingKind(d.kind)) return null;
  const on = await dealsOnListing(businessId, d);
  const own = await listingOwnDeal(businessId, on);
  const opened = new Date(d.openedAt).getTime(); // a NOT NULL column; never its creation time (Rule 4)
  const signed = on.filter((x) => x.id !== d.id && x.id !== own?.id && isWonStage(x.stage) && (x.closedAt == null || new Date(x.closedAt).getTime() >= opened));
  return signed.sort((a, b) => new Date(b.closedAt ?? 0).getTime() - new Date(a.closedAt ?? 0).getTime())[0] ?? null; // rule4-ok: sort key on the closing moment the code stamps
}

/** The rounds of a deal through the round's store, oldest first; withdrawn ones only when asked for. */
export async function roundsOf(businessId: number, dealId: number, withWithdrawn = false): Promise<Projection[]> {
  const found = await TERMS_STORE.find(businessId, { dealId: [dealId] });
  if (!Array.isArray(found)) throw new Error(found.refused);
  return found.filter((r) => withWithdrawn || r.facts.status !== "withdrawn").sort((a, b) => Number(a.facts.version) - Number(b.facts.version));
}

/** The highest round number a deal has ever had, withdrawn rounds included (a number is never given twice). */
export async function topVersion(businessId: number, dealId: number): Promise<number> {
  const rows = await (await db()).select({ v: dealTerms.version }).from(dealTerms).where(and(eq(dealTerms.businessId, businessId), eq(dealTerms.dealId, dealId)));
  return rows.reduce((m, r) => Math.max(m, Number(r.v) || 0), 0);
}

/** A round as the doors hand it out. */
export const roundRowOf = (p: Projection): RecordRow => rowOfProjection(TERMS_ROUND, p);

/** The building a deal is on: its address and town, or null. */
export async function buildingOf(businessId: number, propertyId: number | null): Promise<{ address: string; city: string | null; propertyType: string | null; buildingSf: number | null } | null> {
  if (propertyId == null) return null;
  const p = await rowOf<typeof properties.$inferSelect>(PROPERTY, businessId, propertyId);
  return p ? { address: p.address, city: p.city, propertyType: p.propertyType, buildingSf: p.buildingSf } : null;
}

/** The closings on a deal, open (not ended) ones first. */
export async function closingsOf(businessId: number, dealId: number) {
  return (await rowsOf<typeof closingRecords.$inferSelect>(CLOSING, businessId, { dealId: [dealId] })).sort((a, b) => a.id - b.id);
}

/** His time zone. */
export async function zoneFor(businessId: number): Promise<string> {
  const { changeZoneOf } = await import("../../../records/change");
  return safeZone((await changeZoneOf(businessId)).tz);
}

/** Today in his zone, YYYY-MM-DD. */
export async function todayFor(businessId: number): Promise<string> {
  // The day a thing happened on is today in his time zone (hisDay.ts, the one place): with none on file it is asked, in his words, as
  // every dated step of his does (timezone.ts safeZone); never the server's day in UTC.
  const { getBusinessById } = await import("../../../db");
  const { safeZone } = await import("../../../timezone");
  const { todayInZone } = await import("../../../entities/hisDay");
  return todayInZone(safeZone(((await getBusinessById(businessId)) as { timezone?: string | null } | null | undefined)?.timezone));
}

/**
 * BOTH SIDES OF ONE BUILDING (dual agency; the old start_deal, add_party, change_deal_kind and fix_property said it first):
 * an open deal on the same building on the opposite side of this one puts the firm on both sides, which needs both parties'
 * written consent. The line that leads the answer, or "" when it does not, or consent is recorded. A read that fails is said.
 */
export async function bothSidesNote(businessId: number, dealId: number): Promise<string> {
  try {
    const d = await dealRec(businessId, dealId);
    if (!d || !dealOpen(d) || d.propertyId == null) return "";
    const side = (d.side ?? DEFAULT_SIDE[d.kind as DealKind]) as DealSide;
    const opposite = OPPOSITE_SIDE[side];
    if (!opposite) return "";
    const onBuilding = { propertyId: [d.propertyId] };
    const other = [...await rowsOf<typeof deals.$inferSelect>(DEAL, businessId, onBuilding), ...await rowsOf<typeof deals.$inferSelect>(LISTING, businessId, onBuilding)]
      .sort((a, b) => a.id - b.id)
      .find((x) => x.id !== d.id && dealOpen(x) && (x.side ?? DEFAULT_SIDE[x.kind as DealKind]) === opposite);
    if (!other || d.consentedOn || other.consentedOn) return "";
    return `**Both sides:** you represent the ${side} on ${d.title} and the ${opposite} on ${other.title}, the same building. That is dual agency: it needs both parties' written consent, and nothing on either deal is emailed until it is recorded.\n\n${forClaude(`change_record kind deal op consent on #${d.id} records it once he says both parties consented in writing.`)}`;
  } catch (e) {
    console.error(`[both sides] biz=${businessId} deal=${dealId}: could not be checked: ${(e as Error)?.message ?? String(e)}`);
    return "**Both sides:** whether this deal puts you on both sides of a building could not be checked just now.";
  }
}

/** When and why a deal was marked lost or closed, from its own change line (the close's reason is kept there, never in its notes). */
export async function endedWhy(businessId: number, d: DealRec, tz: string): Promise<{ on: string; why: string }> {
  const [line] = await (await db()).select({ said: recordChanges.said, at: recordChanges.createdAt, op: recordChanges.op }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), eq(recordChanges.recordId, d.id), inArray(recordChanges.kind, [LISTING.changeKind, DEAL.changeKind]), inArray(recordChanges.op, ["close", "follows"]), eq(recordChanges.status, "applied")))
    .orderBy(desc(recordChanges.id)).limit(1);
  const on = d.closedAt ? new Date(d.closedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: tz }) : "";
  // parse-only: trailing punctuation off his own reason, as shown back; decides nothing
  const why = line?.op === "close" && line.said && line.said !== "undo" ? line.said.trim().replace(/[.\s]+$/, "") : "";
  return { on, why };
}

