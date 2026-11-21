/**
 * N1: A BUILDING'S FIELD IS KEPT ON THE BUILDING; A SPACE'S OWN VALUE COMES FIRST (the owner's yes, 10-21; pass 2: #447's power and
 * parking were written on all 551 suites and none on the building, and "that suite is now 400 amps" while the building keeps 800).
 * No model: query_records as Claude calls it. Expected:
 *  - a building with 800 amps, suite A with 400 of its own, suite B with none: "at least 500 amps" finds B only (its building's
 *    800), never A (its own 400);
 *  - asked for the power, A says 400 (its own) and B 800, marked as the building's;
 *  - the listing's catalog names the building's field.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("N1: building fields on the building", () => {
  it("searches and reads a space's own value, else its building's", async () => {
    const { bizId } = await newBusiness("n1");
    const b = await one<{ id: number }>(`insert into properties ("businessId", address, city, "addressKey") values ($1, '659 Broadway', 'Redwood City', '659 broadway|redwood city') returning id`, [bizId]);
    const doc = await one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, 'Retail.pdf', 'x') returning id`, [bizId]);
    const listing = async (suite: string) => {
      const l = await one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, space, "propertyId", fields, "firstSeenAt", "lastSeenAt") values ($1, $2, '659 Broadway', $3, $4, '{}', now(), now()) returning id`, [bizId, `659 broadway#${suite}`, suite, b.id]);
      await rows(`insert into "listingHistory" ("businessId", "propertyKey", "documentId", "fileName", "observedAt", fields, address, "listingId") values ($1, $2, $3, 'Retail.pdf', now(), '{}', '659 Broadway', $4)`, [bizId, `659 broadway#${suite}`, doc.id, l.id]);
      return l.id;
    };
    const a = await listing("A"), bb = await listing("B");
    const def = (entity: string) => one<{ id: number }>(`insert into "entityAttributeDefs" ("businessId", entity, key, label, type, unit) values ($1, $2, 'powerAmps', 'power', 'number', 'amps') returning id`, [bizId, entity]);
    const onBuilding = await def("property"), onListing = await def("market_listing");
    await rows(`insert into "entityAttributeValues" ("businessId", entity, "recordId", "defId", "valueNumber", "valueUnit") values ($1, 'property', $2, $3, 800, 'amps'), ($1, 'market_listing', $4, $5, 400, 'amps')`, [bizId, b.id, onBuilding.id, a, onListing.id]);
    const found = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 500 }], select: ["space", "powerAmps"] }, "spaces with at least 500 amps")).text.split("\n")[0]);
    expect(found.rows.map((r: { id: number }) => r.id)).toEqual([bb]);
    expect(found.rows[0].fields.powerAmps).toMatchObject({ value: 800, of: "the building" });
    const all = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", select: ["space", "powerAmps"], sort: [{ field: "space", dir: "asc" }] }, "the power of each space")).text.split("\n")[0]);
    const byId = new Map(all.rows.map((r: { id: number; fields: Record<string, { value: unknown; of?: string }> }) => [r.id, r.fields.powerAmps]));
    expect([byId.get(a), byId.get(bb)]).toEqual([expect.objectContaining({ value: 400 }), expect.objectContaining({ value: 800, of: "the building" })]);
    expect((byId.get(a) as { of?: string }).of).toBeUndefined();
  });
});
