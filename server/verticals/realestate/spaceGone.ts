/**
 * A SPACE NO LONGER AVAILABLE, THE ONE WRITER (the owner's Flow 9, L52, 10-22: "282 Industrial suite 100C was just leased" was kept as a
 * broker's answer only; the suite still showed available, its shortlists still carried it, and the open deal on it was not flagged).
 * Typed, by ids, no word read: the listing itself is marked (leased or not_available, the day, the answer that said it), so it leaves
 * every available-suite list, search, count and range; every current shortlist row showing it is marked, the row kept as shown; every
 * open deal on it (opened on it, or tied to it) is flagged, the deal not moved. Each through its own store. Returns the lines that
 * name what moved.
 */
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { deals, listings, searchRankings, searches } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { keyBit } from "./identity";
import { dealOpenWhere } from "./entities/deal";

export const OFF_MARKET_AS = ["leased", "not_available"] as const;
export type OffMarketAs = (typeof OFF_MARKET_AS)[number];

const sayDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export async function markSpaceGone(businessId: number, listingId: number, as: OffMarketAs, on: string, opts: { checkId?: number | null; said?: string; exceptDealId?: number | null } = {}): Promise<{ lines: string[]; deals: Array<{ id: number; title: string }>; clients: string[] }> {
  const { MARKET_LISTING_STORE, SEARCH_RANKING_ROW_STORE } = await import("./entities");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const what = as === "leased" ? `leased (${sayDay(on)})` : `no longer available (${sayDay(on)})`;
  // 1. The listing itself.
  const w = await MARKET_LISTING_STORE.update(businessId, listingId, { offMarketAs: as, offMarketOn: on, ...(opts.checkId ? { offMarketCheckId: opts.checkId } : {}) }, { domain: true, op: "off_market", ...(opts.said ? { said: opts.said } : {}) });
  if (!w.ok) throw new Error(w.refused);
  const after = (w as { after?: { label?: string; facts?: Record<string, unknown> } }).after;
  // Its name as its label holds it, the suite in it (marketListing.ts spaceName).
  const label = (await import("./entities/marketListing")).spaceName(after, listingId);
  // 2. Every current shortlist showing it: the row marked, kept as shown.
  const rows = await SEARCH_RANKING_ROW_STORE.find(businessId, { listingId: [listingId] });
  if (!Array.isArray(rows)) throw new Error(rows.refused);
  const rankingIds = Array.from(new Set(rows.map((r) => Number(r.facts.rankingId))));
  const current = rankingIds.length
    ? await db.select({ id: searchRankings.id, client: searches.label }).from(searchRankings).innerJoin(searches, eq(searches.id, searchRankings.searchId))
      .where(and(eq(searchRankings.businessId, businessId), inArray(searchRankings.id, rankingIds), isNull(searchRankings.supersededAt)))
    : [];
  const clients: string[] = [];
  for (const r of rows) {
    const k = current.find((c) => c.id === Number(r.facts.rankingId));
    if (!k) continue;
    const m = await SEARCH_RANKING_ROW_STORE.update(businessId, r.id, { goneAs: as, goneOn: on }, { op: "off_market" });
    if (!m.ok) throw new Error(m.refused);
    clients.push(k.client);
  }
  // 3. Every open deal on it, flagged: on it by its #id, or on the same space by its building and suite (dealsOnSpace).
  const open = await dealsOnSpace(businessId, listingId, opts.exceptDealId ?? null);
  const { dealRec, writeDeal } = await import("./entities/dealWrites");
  const flagged: Array<{ id: number; title: string }> = [];
  for (const { id } of open) {
    const d = await dealRec(businessId, id);
    if (!d) continue;
    await writeDeal(businessId, d, {}, "space_gone", { undo: "his", domain: true, columns: { spaceGoneAs: as, spaceGoneOn: on, spaceGoneListingId: listingId }, ...(opts.said ? { said: opts.said } : {}) });
    flagged.push({ id: d.id, title: d.title });
  }
  const u = Array.from(new Set(clients));
  return {
    deals: flagged, clients: u,
    lines: [
      `**${label}** is marked ${what}: it is out of your available listings, searches, counts and ranges, and kept.`,
      u.length ? `It is marked no longer available on the shortlist${u.length === 1 ? "" : "s"} for ${list(u)}; the shortlist keeps it as it was shown.` : "It is on no current shortlist.",
      flagged.length ? `Flagged on the open deal${flagged.length === 1 ? "" : "s"} on it: ${flagged.map((d) => `**${d.title}**`).join(", ")}.` : "No open deal is on it.",
    ],
  };
}

/**
 * THE OPEN DEALS ON ONE SPACE (Flow 11, 10-23: "Halcyon signed" left Kestrel, opened on 679 Lorimer 210B with no listing id, unflagged), by
 * typed ids and the one suite rule (identity.ts keyBit): every deal in play whose listing on the market is this listing, or a listing
 * marked the same space as it (sameAsId), or that is tied to it; and every deal in play on the listing's own building whose suite is the
 * listing's suite by the identity rule. Archived and deleted deals are out; `except` (the deal that took it) is left out.
 */
export async function dealsOnSpace(businessId: number, listingId: number, except: number | null): Promise<Array<{ id: number }>> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [l] = await db.select({ propertyId: listings.propertyId, space: listings.space }).from(listings).where(and(eq(listings.businessId, businessId), eq(listings.id, listingId)));
  const same = db.select({ id: listings.id }).from(listings).where(and(eq(listings.businessId, businessId), eq(listings.sameAsId, listingId)));
  const live = and(eq(deals.businessId, businessId), dealOpenWhere());
  // A deal tied to the listing's own deal (tiedListingId is that deal's #id, written at a signing: L120, it was compared with a listing's).
  const own = alias(deals, "own");
  const ownDeals = db.select({ id: own.id }).from(own).where(and(eq(own.businessId, businessId), or(eq(own.marketListingId, listingId), inArray(own.marketListingId, same))));
  const byId = await db.select({ id: deals.id }).from(deals).where(and(live, or(eq(deals.marketListingId, listingId), inArray(deals.tiedListingId, ownDeals), inArray(deals.marketListingId, same))));
  const bySuite = l?.propertyId != null && keyBit(l.space) !== ""
    ? (await db.select({ id: deals.id, suite: deals.suite }).from(deals).where(and(live, eq(deals.propertyId, l.propertyId)))).filter((d) => keyBit(d.suite) === keyBit(l.space))
    : [];
  const ids = Array.from(new Set([...byId, ...bySuite].map((d) => d.id))).filter((id) => id !== except).sort((a, b) => a - b);
  return ids.map((id) => ({ id }));
}

/**
 * THE LISTING ON THE MARKET A DEAL'S SPACE IS (Flow 11): its listing by #id, else the one live listing of its building and suite by the
 * identity rule (keyBit); null when none, or several (said by the caller).
 */
export async function listingOfDealSpace(businessId: number, d: { marketListingId?: number | null; propertyId?: number | null; suite?: string | null }): Promise<{ id: number; offMarketAs: string | null } | { several: number } | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const cols = { id: listings.id, offMarketAs: listings.offMarketAs, space: listings.space };
  if (d.marketListingId != null) {
    const [l] = await db.select(cols).from(listings).where(and(eq(listings.businessId, businessId), eq(listings.id, d.marketListingId)));
    if (l) return { id: l.id, offMarketAs: l.offMarketAs ?? null };
  }
  if (d.propertyId == null || keyBit(d.suite) === "") return null;
  const on = (await db.select(cols).from(listings).where(and(eq(listings.businessId, businessId), eq(listings.propertyId, d.propertyId), isNull(listings.sameAsId), isNull(listings.removedAt))))
    .filter((l) => keyBit(l.space) === keyBit(d.suite));
  if (on.length > 1) return { several: on.length };
  return on[0] ? { id: on[0].id, offMarketAs: on[0].offMarketAs ?? null } : null;
}

/**
 * A DEAL WON MARKS ITS SPACE (Flow 11, the owner 10-23: "Halcyon signed" marked the deal won but left suite 210B available): the space's
 * listing on the market marked leased (a purchase: no longer available) on the day it was signed, through markSpaceGone (the one writer:
 * the listing, its shortlists, and every other open deal on the space flagged), in the close's own change set, so one undo puts all of
 * it back. A management engagement takes no space. The lines said with the close.
 */
export async function spaceTakenBySigning(businessId: number, d: { id: number; kind: string; marketListingId?: number | null; propertyId?: number | null; suite?: string | null }, on: string, said: string): Promise<string[]> {
  if (d.kind === "management") return [];
  const l = await listingOfDealSpace(businessId, d);
  if (!l) return d.propertyId != null && keyBit(d.suite) !== "" ? ["No listing of its space is on file, so no listing was marked."] : [];
  if ("several" in l) return [`${l.several} listings on file are its space, so none was marked: say which one it is.`];
  if (l.offMarketAs) return [];
  const as: OffMarketAs = d.kind === "buyer_rep" || d.kind === "listing_sale" ? "not_available" : "leased";
  return (await markSpaceGone(businessId, l.id, as, on, { said, exceptDealId: d.id })).lines;
}

/**
 * A SPACE AVAILABLE AGAIN (the owner's decision 10-22: a later broker answer "available yes" brings the suite back): the listing's
 * mark cleared, every shortlist row's mark for it cleared, every deal's flag for it cleared, each through its store, so each change is
 * on the record of changes; nothing deleted. A listing not marked: nothing to do, and nothing said.
 */
export async function bringSpaceBack(businessId: number, listingId: number, opts: { said?: string } = {}): Promise<{ lines: string[] }> {
  const { MARKET_LISTING_STORE, SEARCH_RANKING_ROW_STORE } = await import("./entities");
  const now = await MARKET_LISTING_STORE.get(businessId, listingId);
  if (!now || now.facts.offMarketAs == null) return { lines: [] };
  const label = (await import("./entities/marketListing")).spaceName(now, listingId);
  const was = String(now.facts.offMarketAs);
  const w = await MARKET_LISTING_STORE.update(businessId, listingId, { offMarketAs: null, offMarketOn: null, offMarketCheckId: null }, { domain: true, op: "back_on_market", clear: ["offMarketAs", "offMarketOn", "offMarketCheckId"], ...(opts.said ? { said: opts.said } : {}) });
  if (!w.ok) throw new Error(w.refused);
  const rows = await SEARCH_RANKING_ROW_STORE.find(businessId, { listingId: [listingId] });
  if (!Array.isArray(rows)) throw new Error(rows.refused);
  let cleared = 0;
  for (const r of rows.filter((x) => x.facts.goneAs != null)) {
    const m = await SEARCH_RANKING_ROW_STORE.update(businessId, r.id, { goneAs: null, goneOn: null }, { op: "back_on_market", clear: ["goneAs", "goneOn"] });
    if (!m.ok) throw new Error(m.refused);
    cleared++;
  }
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const flaggedIds = await db.select({ id: deals.id }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.spaceGoneListingId, listingId)));
  const { dealRec, writeDeal } = await import("./entities/dealWrites");
  const unflagged: string[] = [];
  for (const { id } of flaggedIds) {
    const d = await dealRec(businessId, id);
    if (!d || !d.spaceGoneAs) continue;
    await writeDeal(businessId, d, {}, "space_back", { undo: "his", domain: true, columns: { spaceGoneAs: null, spaceGoneOn: null, spaceGoneListingId: null }, ...(opts.said ? { said: opts.said } : {}) });
    unflagged.push(d.title);
  }
  return {
    lines: [
      `**${label}** is available again (it was marked ${was === "leased" ? "leased" : "no longer available"}): it is back in your available listings, searches, counts and ranges.`,
      ...(cleared ? [`Its mark is taken off ${cleared === 1 ? "the shortlist row that shows it" : `the ${cleared} shortlist rows that show it`}.`] : []),
      ...(unflagged.length ? [`The flag is taken off the deal${unflagged.length === 1 ? "" : "s"} on it: ${unflagged.map((t) => `**${t}**`).join(", ")}.`] : []),
    ],
  };
}

/** What a deal's flag says, for its status and the board ("the space was leased October 22, 2026"). Pure. */
export function spaceGoneSaid(d: { spaceGoneAs?: string | null; spaceGoneOn?: string | null }): string {
  if (!d.spaceGoneAs) return "";
  return `the space it is on was ${d.spaceGoneAs === "leased" ? "leased" : "taken off the market"}${d.spaceGoneOn ? ` ${sayDay(String(d.spaceGoneOn).slice(0, 10))}` : ""}`;
}
