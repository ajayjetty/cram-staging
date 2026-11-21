/**
 * HIS LISTINGS THAT ARE THE SAME SPACE, MARKED, NEVER DELETED (the owner's yes, 10-21, #70: "what duplicates merge yes sure lets
 * do that"). Typed comparisons only, sameSpace.ts rule 3: at one address and ZIP, the same size on both and no other part
 * (suite, floor, lease type, rent) that differs where both state it. Of each such pair the OLDER listing is kept (first seen,
 * then #id); it takes only the values it has none of from the other, through his listings' one write path (a reading of its
 * own, with its line on the record of changes); the other is marked with the listing kept and the moment (sameAsId, sameAsAt,
 * 0083). No row is deleted, and nothing else of either is changed. A marked listing is in no list, count or match; a file
 * that lists it again writes to the one kept (listingsTable.ts).
 *
 * twinsPlan reads and decides, writing nothing; markTwins writes the plan it is given. Run by scripts/mark-listing-twins.ts.
 */
import { noPartDiffers } from "./sameSpace";
import { LISTING_VALUE_FACTS } from "./entities/marketListing";
import type { MarketListingRow } from "./marketStore";

export type TwinPair = {
  kept: { id: number; address: string; firstSeenAt: Date; propertyKey: string };
  marked: { id: number; address: string; firstSeenAt: Date };
  /** The values the kept listing has none of, taken from the marked one, by field. */
  fills: Record<string, unknown>;
};
export type TwinsPlan = { listingsBefore: number; listingsAfter: number; pairs: TwinPair[] };

const blank = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);

/** The pairs among these listings, the older of each kept. Pure. */
export function twinsOf(listings: MarketListingRow[]): TwinsPlan {
  const live = listings.filter((l) => l.removedAt == null && l.sameAsId == null && !(l.fields as { setAside?: unknown }).setAside);
  const groups = new Map<string, MarketListingRow[]>();
  for (const l of live) {
    const k = `${l.address.toLowerCase()}|${String((l as unknown as { zip?: unknown }).zip ?? "")}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const pairs: TwinPair[] = [];
  for (const ls of Array.from(groups.values())) {
    if (ls.length < 2) continue;
    const ordered = ls.slice().sort((a, b) => a.firstSeenAt.getTime() - b.firstSeenAt.getTime() || a.id - b.id);
    const keepers: Array<{ l: MarketListingRow; taken: Record<string, unknown> }> = [];
    for (const l of ordered) {
      const k = keepers.find((x) => noPartDiffers(x.l as never, l as never));
      if (!k) { keepers.push({ l, taken: {} }); continue; }
      const fills: Record<string, unknown> = {};
      for (const f of LISTING_VALUE_FACTS) {
        const mine = (k.l as unknown as Record<string, unknown>)[f], theirs = (l as unknown as Record<string, unknown>)[f];
        if (f !== "address" && blank(mine) && !(f in k.taken) && !blank(theirs)) { fills[f] = theirs; k.taken[f] = theirs; }
      }
      pairs.push({
        kept: { id: k.l.id, address: k.l.address, firstSeenAt: k.l.firstSeenAt, propertyKey: k.l.propertyKey },
        marked: { id: l.id, address: l.address, firstSeenAt: l.firstSeenAt },
        fills,
      });
    }
  }
  return { listingsBefore: live.length, listingsAfter: live.length - pairs.length, pairs };
}

/**
 * THE COPIES AN OLD SERVER'S IMPORT WROTE (M1, 10-21). Railway's Testing environment shares the live database and ran the code of
 * 10-05 (deployment 8b587d74b7): its catch-up tick re-imported every export whose readings did not say its own reader (7) in their
 * JSON, which today's readings never do, and wrote each row straight into the listings table under its old key ("1 adrian ct|94010",
 * no "#"), with no reading of its own and no line on the record of changes: 455 rows of upload #429, 215 of #432.
 * Each such copy (a key with no identity part: every key the import writes now has one) is paired with the one live listing of
 * the same upload whose key is its key and then "#": the copy is marked the same space as it, and takes nothing from it (its values
 * are that old import's, never a file's reading on file now). A copy with no such listing, or several, is left and named. Pure.
 */
export function oldImportPairs(listings: MarketListingRow[]): TwinsPlan & { unpaired: Array<{ id: number; address: string; why: string }> } {
  const live = listings.filter((l) => l.removedAt == null && l.sameAsId == null);
  // parse-only: our own listing key's identity mark ("#"), never his words
  const old = live.filter((l) => !l.propertyKey.includes("#") && l.lastDocumentId != null);
  const pairs: TwinPair[] = [];
  const unpaired: Array<{ id: number; address: string; why: string }> = [];
  for (const o of old) {
    // parse-only: our own keys, the old one and the same with its identity part after "#"
    const same = live.filter((l) => l.id !== o.id && l.lastDocumentId === o.lastDocumentId && l.propertyKey.startsWith(`${o.propertyKey}#`));
    if (same.length !== 1) { unpaired.push({ id: o.id, address: o.address, why: same.length ? `${same.length} listings of upload #${o.lastDocumentId} have its key` : `no listing of upload #${o.lastDocumentId} has its key` }); continue; }
    const k = same[0];
    pairs.push({ kept: { id: k.id, address: k.address, firstSeenAt: k.firstSeenAt, propertyKey: k.propertyKey }, marked: { id: o.id, address: o.address, firstSeenAt: o.firstSeenAt }, fills: {} });
  }
  return { listingsBefore: live.length, listingsAfter: live.length - pairs.length, pairs, unpaired };
}

/** His listings' pairs, read through the store; nothing written. */
export async function twinsPlan(businessId: number): Promise<TwinsPlan> {
  const { marketListings } = await import("./marketStore");
  return twinsOf(await marketListings(businessId));
}

/**
 * The plan, written: each kept listing's values it had none of, as a reading of its own through the one write path; each
 * other listing marked with the one kept and the moment, all in one transaction: a write a store refuses is thrown, and
 * nothing of the plan is kept. Returns what was written.
 */
export async function markTwins(businessId: number, plan: TwinsPlan, now = new Date()): Promise<{ filled: number; marked: number }> {
  const { writeListingRows } = await import("./listingsTable");
  const { MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  let filled = 0, marked = 0;
  await inOneTransaction(businessId, async () => { for (const p of plan.pairs) {
    const said = `Listing #${p.marked.id} is the same space as #${p.kept.id} (${p.kept.address}): kept #${p.kept.id}, the older, marked #${p.marked.id}`;
    if (Object.keys(p.fills).length) {
      await writeListingRows(businessId, { kind: "chat", said, changeKey: `same-as-${p.kept.id}-${p.marked.id}` }, now,
        [{ key: p.kept.propertyKey, listingId: p.kept.id, fields: { address: p.kept.address, ...p.fills } as never }]);
      filled++;
    }
    const w = await MARKET_LISTING_STORE.update(businessId, p.marked.id, { sameAsId: p.kept.id, sameAsAt: now.toISOString() }, { domain: true, op: "same_as", said });
    if (!w.ok) throw new RefusedWrite(`Listing #${p.marked.id} was not marked: ${w.refused}`);
    marked++;
  } });
  return { filled, marked };
}

/**
 * THE SAME SPACE, DECIDED IN CODE (build-1031 Rule 8, the owner 10-30 with the desk's ruling: same building, address, suite and size, and
 * the same floor and lease type, the 10-23 identity rule). Two live listings that agree on all six, each part compared as stated (an
 * empty part agrees only with an empty one), are one space: the older is kept and takes only the values it has none of, the other is
 * marked the same as it (markTwins: sameAsId, sameAsAt; nothing deleted, its history kept). Groups that agree on all but floor or lease
 * type are not merged: listed for the owner, never guessed. Pure.
 */
export function sameSpaceOf(listings: MarketListingRow[]): TwinsPlan & { listed: Array<{ ids: number[]; address: string; differs: string }> } {
  const live = listings.filter((l) => l.removedAt == null && l.sameAsId == null && l.propertyId != null);
  const part = (v: unknown) => (v == null ? "" : String(v).trim().toLowerCase());
  const f = (l: MarketListingRow) => l.fields as unknown as Record<string, unknown>;
  const placeKey = (l: MarketListingRow) => [l.propertyId, part(l.address), part(f(l).space), part(f(l).sfMin), part(f(l).sfMax)].join("|");
  const byPlace = new Map<string, MarketListingRow[]>();
  for (const l of live) byPlace.set(placeKey(l), [...(byPlace.get(placeKey(l)) ?? []), l]);
  const pairs: TwinPair[] = [];
  const listed: Array<{ ids: number[]; address: string; differs: string }> = [];
  for (const group of Array.from(byPlace.values())) {
    if (group.length < 2) continue;
    const bySpace = new Map<string, MarketListingRow[]>();
    for (const l of group) { const k = `${part(f(l).floor)}|${part(f(l).leaseType)}`; bySpace.set(k, [...(bySpace.get(k) ?? []), l]); }
    if (bySpace.size > 1) {
      const differs = [new Set(group.map((l) => part(f(l).floor))).size > 1 ? "floor" : "", new Set(group.map((l) => part(f(l).leaseType))).size > 1 ? "lease type" : ""].filter(Boolean).join(" and ");
      listed.push({ ids: group.map((l) => l.id).sort((a, b) => a - b), address: group[0].address, differs });
    }
    for (const same of Array.from(bySpace.values())) {
      if (same.length < 2) continue;
      const [kept, ...rest] = same.slice().sort((a, b) => a.firstSeenAt.getTime() - b.firstSeenAt.getTime() || a.id - b.id);
      const taken: Record<string, unknown> = {};
      for (const l of rest) {
        const fills: Record<string, unknown> = {};
        for (const k of LISTING_VALUE_FACTS) {
          const mine = (kept as unknown as Record<string, unknown>)[k], theirs = (l as unknown as Record<string, unknown>)[k];
          if (k !== "address" && blank(mine) && !(k in taken) && !blank(theirs)) { fills[k] = theirs; taken[k] = theirs; }
        }
        pairs.push({ kept: { id: kept.id, address: kept.address, firstSeenAt: kept.firstSeenAt, propertyKey: kept.propertyKey }, marked: { id: l.id, address: l.address, firstSeenAt: l.firstSeenAt }, fills });
      }
    }
  }
  return { listingsBefore: live.length, listingsAfter: live.length - pairs.length, pairs, listed };
}
