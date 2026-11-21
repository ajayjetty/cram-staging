/**
 * EACH SUITE ON ITS OWN ADDRESS'S BUILDING, FOR THE ROWS ALREADY ON FILE (the owner's yes, 10-21, D5: a listing printing several
 * addresses put every suite on the first address's building: 34 in #433, #121777 2080 Republic Ave on "2064 Republic Ave"; 10 in
 * #434). The read now makes one building per address (reportSpaces.ts); this moves the listings an upload's read left on another
 * address's building.
 *
 * For an upload: each live listing it holds whose building is at another address than its own (address, case aside) is moved to
 * the building at its own address: the one on file by the building's own key (its address and town, the property contract's
 * addressKey), else one put on file from the listing's own address, town and ZIP, with the state of the building it was on (the
 * same listing line printed it). Moved through the stores, each on its line of the record of changes; nothing deleted, the old
 * building stays as it is.
 * relinkPlan reads and decides, writing nothing; applyRelink writes the plan it is given, in one transaction. Run by
 * scripts/relink-suite-buildings.ts.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { listingHistory, listings, properties } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { propertyKey } from "./deals";

export type RelinkPlan = {
  uploadId: number;
  moves: Array<{ listingId: number; address: string; from: { id: number; address: string }; to: { id: number; address: string } | { make: { address: string; city: string | null; postalCode: string | null; state: string | null } } }>;
};

/** The listings of an upload on another address's building, and where each goes. Read only. */
export async function relinkPlan(businessId: number, uploadId: number): Promise<RelinkPlan> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const ids = (await db.selectDistinct({ id: listingHistory.listingId }).from(listingHistory)
    .where(and(eq(listingHistory.businessId, businessId), eq(listingHistory.documentId, uploadId), isNull(listingHistory.removedAt)))).map((r) => r.id).filter((x): x is number => x != null);
  const plan: RelinkPlan = { uploadId, moves: [] };
  if (!ids.length) return plan;
  const ls = await db.select({ id: listings.id, address: listings.address, town: listings.town, zip: listings.zip, propertyId: listings.propertyId }).from(listings)
    .where(and(eq(listings.businessId, businessId), inList(listings.id, ids), isNull(listings.removedAt), isNull(listings.sameAsId)));
  const props = await db.select({ id: properties.id, address: properties.address, city: properties.city, state: properties.state, addressKey: properties.addressKey }).from(properties)
    .where(eq(properties.businessId, businessId));
  const byId = new Map(props.map((p) => [p.id, p] as const));
  const byKey = new Map(props.map((p) => [p.addressKey, p] as const));
  for (const l of ls) {
    const on = l.propertyId != null ? byId.get(l.propertyId) : undefined;
    // parse-only: two addresses compared, their case and outer spaces aside
    // resolver-ok: an address tied record to record (a listing, a building, a reading), not his words; the listing area's item 2.L (1aj), desk 1cf
    if (!on || on.address.trim().toLowerCase() === l.address.trim().toLowerCase()) continue;
    // EMPTY MEANS UNKNOWN (build-1031 Rule 4): the space's own town; another building's is never its.
    const city = l.town ?? null;
    const there = byKey.get(propertyKey(l.address, city));
    plan.moves.push({ listingId: l.id, address: l.address, from: { id: on.id, address: on.address },
      to: there ? { id: there.id, address: there.address } : { make: { address: l.address, city, postalCode: l.zip ?? null, state: on.state ?? null } } });
  }
  return plan;
}

/** The plan, as lines. Pure. */
export function relinkPlanLines(p: RelinkPlan): string[] {
  const made = new Set(p.moves.flatMap((m) => ("make" in m.to ? [m.to.make.address.toLowerCase()] : []))).size;
  return [
    `upload #${p.uploadId}: ${p.moves.length} listings on another address's building; ${made} buildings to put on file`,
    ...p.moves.map((m) => `  #${m.listingId} ${m.address}: from building #${m.from.id} ${m.from.address} to ${"id" in m.to ? `building #${m.to.id} ${m.to.address}` : `a new building at ${m.to.make.address}`}`),
  ];
}

/** The plan, written in one transaction: each building put on file once, each listing moved. Throws a refusal. */
export async function applyRelink(businessId: number, p: RelinkPlan): Promise<{ moved: number; made: number }> {
  if (!p.moves.length) return { moved: 0, made: 0 };
  const { PROPERTY_STORE, MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const said = `each suite of upload #${p.uploadId} on its own address's building`;
  return inOneTransaction(businessId, async () => {
    const made = new Map<string, number>();
    let moved = 0;
    for (const m of p.moves) {
      let to: number;
      if ("id" in m.to) to = m.to.id;
      else {
        const k = m.to.make.address.trim().toLowerCase();
        const had = made.get(k);
        if (had != null) to = had;
        else {
          const w = await PROPERTY_STORE.upsert(businessId, Object.fromEntries(Object.entries(m.to.make).filter(([, v]) => v != null)), { said, op: "relink" });
          if (!w.ok) throw new RefusedWrite(`the building at ${m.to.make.address} was not put on file: ${w.refused}`);
          made.set(k, w.id);
          to = w.id;
        }
      }
      const w = await MARKET_LISTING_STORE.update(businessId, m.listingId, { propertyId: to }, { domain: true, op: "relink", said });
      if (!w.ok) throw new RefusedWrite(`listing #${m.listingId} was not moved: ${w.refused}`);
      moved++;
    }
    return { moved, made: made.size };
  });
}
