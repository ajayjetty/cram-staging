/**
 * D5: EACH SUITE ON ITS OWN ADDRESS'S BUILDING (the owner's yes, 10-21; #121777 2080 Republic Ave was put on 2064 Republic Ave's
 * building). Expected:
 *  - the read: a listing whose spaces print two addresses names two buildings, each space tied to its own address's;
 *  - the rows already on file: relinkPlan moves the 2080 suite from the 2064 building to a building at 2080 (put on file once),
 *    leaves the 2064 suite where it is, and applyRelink writes it; read back, nothing is left to move; the 2064 building stays.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows } from "./helpers";
import { withBusinessScope } from "../../server/tenant";
import { spacesOfRead } from "../../server/verticals/realestate/reportSpaces";
import { applyRelink, relinkPlan } from "../../server/verticals/realestate/relinkBuildings";

describe("D5: each suite on its own address's building", () => {
  it("the read names a building per address of a listing", () => {
    const about = { labels: [{ label: "Address", field: "address" }, { label: "City", field: "town" }, { label: "Suite", field: "space" }, { label: "SF", field: "sfMin" }] };
    const read = spacesOfRead([
      { listing: "7", page: 3, level: "building", printed: { Address: "2064 Republic Ave", City: "Hayward" } },
      { listing: "7", page: 3, printed: { Suite: "A", SF: "5,000" } },
      { listing: "7", page: 3, printed: { Address: "2080 Republic Ave", Suite: "B", SF: "6,000" } },
    ], about, []);
    if (!("rows" in read)) throw new Error(JSON.stringify(read));
    const at = new Map(read.buildings.map((b) => [b.ref, "address" in b ? b.address : ""] as const));
    expect(read.rows.map((r) => [r.cells.space, at.get(r.building!)])).toEqual([["A", "2064 Republic Ave"], ["B", "2080 Republic Ave"]]);
  });

  it("moves a suite on file to the building at its own address", async () => {
    const { bizId } = await newBusiness("d5");
    const doc = await one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, 'SouthPR.pdf', 'text') returning id`, [bizId]);
    const b2064 = await one<{ id: number; streetKey: string }>(`insert into properties ("businessId", address, city, state, "addressKey") values ($1, '2064 Republic Ave', 'Hayward', 'CA', '2064 republic ave|hayward') returning id, "streetKey"`, [bizId]);
    const listing = (address: string, suite: string) => one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, town, zip, space, "propertyId", "streetKey", fields, "firstSeenAt", "lastSeenAt") values ($1, $2, $3, 'Hayward', '94545', $4, $5, $6, '{}', now(), now()) returning id`, [bizId, `${address}#${suite}`, address, suite, b2064.id, b2064.streetKey]);
    const a = await listing("2064 Republic Ave", "A"), b = await listing("2080 Republic Ave", "B");
    for (const l of [a, b]) await rows(`insert into "listingHistory" ("businessId", "propertyKey", "documentId", "fileName", "observedAt", fields, address, "listingId") values ($1, $2, $3, 'SouthPR.pdf', now(), '{}', 'x', $4)`, [bizId, `k${l.id}`, doc.id, l.id]);
    const plan = await withBusinessScope(bizId, () => relinkPlan(bizId, doc.id));
    expect(plan.moves.map((m) => [m.listingId, m.from.id, "make" in m.to ? m.to.make.address : m.to.id])).toEqual([[b.id, b2064.id, "2080 Republic Ave"]]);
    expect(await withBusinessScope(bizId, () => applyRelink(bizId, plan))).toEqual({ moved: 1, made: 1 });
    const now = await rows<{ id: number; address: string; building: string }>(`select l.id, l.address, p.address as building from listings l join properties p on p.id = l."propertyId" where l."businessId" = $1 order by l.id`, [bizId]);
    expect(now.map((r) => [r.address, r.building])).toEqual([["2064 Republic Ave", "2064 Republic Ave"], ["2080 Republic Ave", "2080 Republic Ave"]]);
    expect((await withBusinessScope(bizId, () => relinkPlan(bizId, doc.id))).moves).toEqual([]);
    expect((await rows(`select id from properties where "businessId" = $1`, [bizId])).length).toBe(2);
  });
});
