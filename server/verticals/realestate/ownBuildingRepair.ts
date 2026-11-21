/**
 * EACH SPACE ON THE BUILDING AT ITS OWN ADDRESS, FOR THE LISTINGS ON FILE (build-1031 Rule 1C and Rule 2, for the owner's yes; the
 * owner's rule of 10-21, D5: one building per address, relinkBuildings.ts for one upload). A report read before 0196 could put a space
 * on the building its printed listing number named although that building is at another address (a park: one number over spaces at
 * several addresses), so that building's facts read as the space's. The plan lists, per listing on a building, what it becomes:
 *  - "key": on its own building already; its street key is filled (0196), nothing else changes;
 *  - "moved": moved to the building on file at its own address (its address and town, else its street when one building has it);
 *  - "made": no building on file is at its own address: one is put on file from the listing's own address, town and ZIP (nothing
 *    else; no other building's facts), and the listing moved to it.
 * Apply writes exactly the plan in one transaction, through the stores (each move and each building made on the record of changes),
 * each listing only while it is still on the building the plan read. The listings and the buildings they were on stay (rule 5). No
 * model call; addresses compare by the one identity rule (identity.ts).
 */
import { sql } from "drizzle-orm";
import { getDb, getSql } from "../../db";
import { addressKeyOf, isOwnBuilding, propertyKey } from "./identity";
import { townOfZip } from "../../modules/file-reading/zipTown";

export type OwnBuildingStep = { id: number; address: string; from: number | null; fromAddress: string | null; streetKey: string } & (
  | { how: "key"; to: number; toAddress: string }
  | { how: "moved"; to: number; toAddress: string }
  | { how: "made"; make: { address: string; city: string | null; postalCode: string | null } }
  /** UNCLEAR, for the owner: its own building would have the key of one on file at the same street in another ZIP (no town names
   *  either), and one account holds one building per key; nothing is written for it. */
  | { how: "unclear"; why: string });

/** What the repair would write on one account's listings. Read only. */
export async function ownBuildingPlan(businessId: number): Promise<OwnBuildingStep[]> {
  const q = await getSql();
  if (!q) throw new Error("the database is not available just now");
  // Every listing: on a building, or on none (build-1031 Rule 1C, the desk's ruling 10-30: a space always has its building).
  const rows = await q<Array<{ id: number; address: string; town: string | null; zip: string | null; streetKey: string | null; pid: number | null; pAddress: string | null; pKey: string | null; pZip: string | null }>>`
    select l.id, l.address, l.town, l.zip, l."streetKey", p.id as pid, p.address as "pAddress", p."addressKey" as "pKey", p."postalCode" as "pZip"
      from listings l left join properties p on p.id = l."propertyId" where l."businessId" = ${businessId} and trim(l.address) <> '' order by l.id`;
  const buildings = await q<Array<{ id: number; address: string; addressKey: string; postalCode: string | null }>>`
    select id, address, "addressKey", "postalCode" from properties where "businessId" = ${businessId} and "removedAt" is null`;
  const byKey = new Map<string, Array<{ id: number; address: string; postalCode: string | null }>>();
  const byStreet = new Map<string, Array<{ id: number; address: string; postalCode: string | null }>>();
  for (const b of buildings) {
    byKey.set(b.addressKey, [...(byKey.get(b.addressKey) ?? []), b]);
    const street = b.addressKey.split("|")[0];
    byStreet.set(street, [...(byStreet.get(street) ?? []), b]);
  }
  const out: OwnBuildingStep[] = [];
  for (const r of rows) {
    const streetKey = addressKeyOf(r.address);
    const base = { id: r.id, address: r.address, from: r.pid, fromAddress: r.pAddress, streetKey };
    if (r.pid != null && r.pKey != null && isOwnBuilding(r.address, r.pKey, { space: r.zip, building: r.pZip })) {
      if (r.streetKey !== streetKey) out.push({ ...base, how: "key", to: r.pid, toAddress: r.pAddress! });
      continue;
    }
    // Its town, else its ZIP's (the M2 rule, as the one write path keys a building).
// rule4-ok: the town of its ZIP by the US postal table, the owner's M2 rule, as its listing keeps it (townSource zip)
    const town = r.town ?? townOfZip(r.zip)?.city ?? null;
    const found = (byKey.get(propertyKey(r.address, town)) ?? byStreet.get(streetKey) ?? []).filter((b) => isOwnBuilding(r.address, propertyKey(b.address, null), { space: r.zip, building: b.postalCode }));
    const taken = byKey.get(propertyKey(r.address, town)) ?? [];
    out.push(found.length === 1 ? { ...base, how: "moved", to: found[0].id, toAddress: found[0].address }
      : !found.length && taken.length ? { ...base, how: "unclear", why: `its building would be keyed as #${taken[0].id} ${taken[0].address} (ZIP ${taken[0].postalCode ?? "not on file"}), its own ZIP ${r.zip}; no town names either` }
      : { ...base, how: "made", make: { address: r.address, city: town, postalCode: r.zip } });
  }
  return out;
}

/** The plan as lines for the owner: the counts, then every listing that moves. Pure. */
export function ownBuildingLines(plan: OwnBuildingStep[]): string[] {
  const n = (h: OwnBuildingStep["how"]) => plan.filter((p) => p.how === h).length;
  const made = new Set(plan.flatMap((p) => (p.how === "made" ? [propertyKey(p.make.address, p.make.city)] : []))).size;
  return [
    `${plan.length} listings: ${plan.filter((p) => p.from == null).length} on no building before, ${n("key")} on their own building (street key filled), ${n("moved")} moved to the building on file at their own address, ${n("made")} moved to a building put on file at their own address (${made} buildings, address, town and ZIP only), ${n("unclear")} UNCLEAR for the owner (left as they are).`,
    ...plan.filter((p) => p.how !== "key").map((p) => `#${p.id} ${p.address}: ${p.from == null ? "was on no building" : `was on #${p.from} ${p.fromAddress}`}; ${p.how === "moved" ? `now on #${p.to} ${p.toAddress}` : p.how === "made" ? `now on a new building at ${p.make.address}${p.make.city ? `, ${p.make.city}` : ""}` : p.how === "unclear" ? `UNCLEAR, left as it is: ${p.why}` : ""}`),
  ];
}

/** Writes exactly the plan in one transaction, each listing only while it is still on the building the plan read. Returns listings written. */
export async function applyOwnBuilding(businessId: number, plan: OwnBuildingStep[]): Promise<number> {
  const { PROPERTY_STORE, MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const said = "each space on the building at its own address (build-1031 Rule 1C)";
  return inOneTransaction(businessId, async () => {
    const db = (await getDb())!;
    const made = new Map<string, number>();
    let written = 0;
    for (const p of plan) {
      if (p.how === "unclear") continue;
      if (p.how === "key") {
        const done = await db.execute(sql`update listings set "streetKey" = ${p.streetKey} where id = ${p.id} and "businessId" = ${businessId} and "propertyId" = ${p.from} returning id`);
        written += Array.from(done as unknown as unknown[]).length;
        continue;
      }
      let to: number;
      if (p.how === "moved") to = p.to;
      else {
        const k = propertyKey(p.make.address, p.make.city);
        const had = made.get(k);
        if (had != null) to = had;
        else {
          const w = await PROPERTY_STORE.upsert(businessId, Object.fromEntries(Object.entries(p.make).filter(([, v]) => v != null)), { said, op: "relink" });
          if (!w.ok) throw new RefusedWrite(`the building at ${p.make.address} was not put on file: ${w.refused}`);
          made.set(k, w.id);
          to = w.id;
        }
      }
      const now = await MARKET_LISTING_STORE.get(businessId, p.id);
      if (!now || (now.facts.propertyId ?? null) !== p.from) continue;
      const w = await MARKET_LISTING_STORE.update(businessId, p.id, { propertyId: to }, { domain: true, op: "relink", said });
      if (!w.ok) throw new RefusedWrite(`listing #${p.id} was not moved: ${w.refused}`);
      written++;
    }
    return written;
  });
}

/** THE OLD-SHAPE COUNT (Rule 2): listings on a building with no street key, or on a building at another address. 0 before 0197. */
export async function ownBuildingLeft(businessId: number): Promise<number> {
  const q = await getSql();
  if (!q) throw new Error("the database is not available just now");
  const rows = await q<Array<{ address: string; zip: string | null; streetKey: string | null; pKey: string | null; pZip: string | null }>>`
    select l.address, l.zip, l."streetKey", p."addressKey" as "pKey", p."postalCode" as "pZip" from listings l left join properties p on p.id = l."propertyId" where l."businessId" = ${businessId} and trim(l.address) <> ''`;
  return rows.filter((r) => r.pKey == null || r.streetKey == null || !isOwnBuilding(r.address, r.pKey, { space: r.zip, building: r.pZip }) || r.streetKey !== r.pKey.split("|")[0]).length;
}
