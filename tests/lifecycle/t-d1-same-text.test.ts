/**
 * D1 AND D4: THE SAME FILE UPLOADED AGAIN (the owner's yes, 10-21; sameTextUploads.ts). Rows as the reads of #431 and #434 left
 * them, in small: upload A and the later upload B of the very same text; A's read made a bullet a listing ("• Lots of parking")
 * and gave suite 90 the listing's $8.75; B's read has suite 90 with no rent. Expected after the plan is written:
 *  - A's readings marked taken off, none deleted;
 *  - the bullet's listing, which only A held, marked taken off, its row kept;
 *  - suite 90 still listed, its rent taken off (only A stated it), its size kept (B states it too);
 *  - the rent's old value kept on its line of the record of changes;
 *  - D3: suite 17-B's rent top 3.50, from the earlier read, which the later read states as 2.95: set to 2.95;
 *  - an upload of other text changes nothing.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, inAccount } from "./helpers";
import { applySame, samePlan } from "../../server/verticals/realestate/sameTextUploads";

describe("D1/D4: the same file uploaded again", () => {
  it("takes off by marking what only the earlier read had", async () => {
    const { bizId } = await newBusiness("d1");
    const doc = (name: string, text: string) => one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, $2, $3) returning id`, [bizId, name, text]);
    const a = await doc("RetailReport3.pdf", "the report's whole text");
    const other = await doc("Other.pdf", "another report");
    const b = await doc("RetailReport.pdf", "the report's whole text");
    const listing = (key: string, address: string, rent: number | null, top = rent) => one<{ id: number }>(`insert into listings ("businessId", "propertyKey", address, space, "sfMin", "sfMax", "rentMonthMin", "rentMonthMax", fields, "firstSeenAt", "lastSeenAt") values ($1, $2, $3, '90', 1200, 1200, $4, $5, '{}', now(), now()) returning id`, [bizId, key, address, rent, top]);
    const bullet = await listing("bullet#1", "• Lots of parking", null);
    const suite = await listing("1010 El Paseo Real#90", "1010 El Paseo Real", 8.75);
    const reading = (d: number, key: string, address: string, l: number, rent: number | null, top = rent) => one<{ id: number }>(`insert into "listingHistory" ("businessId", "propertyKey", "documentId", "fileName", "observedAt", fields, address, space, "sfMin", "sfMax", "rentMonthMin", "rentMonthMax", "listingId") values ($1, $2, $3, 'f.pdf', now(), '{}', $4, '90', 1200, 1200, $5, $6, $7) returning id`, [bizId, key, d, address, rent, top, l]);
    await reading(a.id, "bullet#1", "• Lots of parking", bullet.id, null);
    await reading(a.id, "1010 El Paseo Real#90", "1010 El Paseo Real", suite.id, 8.75);
    await reading(b.id, "1010 El Paseo Real#90", "1010 El Paseo Real", suite.id, null);
    // D3: suite 17-B kept the earlier read's rent top 3.50; the later read of it states 2.95 to 2.95.
    const s17 = await listing("15-17 W 43rd Ave#17-B", "15-17 W 43rd Ave", 2.95, 3.5);
    await reading(a.id, "15-17 W 43rd Ave#17-B", "15-17 W 43rd Ave", s17.id, 2.95, 3.5);
    await reading(b.id, "15-17 W 43rd Ave#17-B", "15-17 W 43rd Ave", s17.id, 2.95, 2.95);

    expect((await inAccount(bizId, () => samePlan(bizId, other.id))).readingsOff).toEqual([]);
    const plan = await inAccount(bizId, () => samePlan(bizId, b.id));
    expect(plan.earlier.map((e) => e.id)).toEqual([a.id]);
    expect([plan.readingsOff.length, plan.listingsOff.map((l) => l.id), plan.valuesOff.map((v) => v.field).sort()]).toEqual([3, [bullet.id], ["rentMonthMax", "rentMonthMin"]]);
    expect(plan.valuesSet.map((v) => [v.listingId, v.field, v.from, v.to])).toEqual([[s17.id, "rentMonthMax", 3.5, 2.95]]);
    expect(await inAccount(bizId, () => applySame(bizId, plan))).toEqual({ readings: 3, listings: 1, values: 3 });

    const h = await rows<{ documentId: number; off: boolean }>(`select "documentId", "removedAt" is not null as off from "listingHistory" where "businessId" = $1 order by id`, [bizId]);
    expect(h).toEqual([{ documentId: a.id, off: true }, { documentId: a.id, off: true }, { documentId: b.id, off: false }, { documentId: a.id, off: true }, { documentId: b.id, off: false }]);
    const l = await rows<{ id: number; off: boolean; rent: number | null; top: number | null; sf: number | null }>(`select id, "removedAt" is not null as off, "rentMonthMin" as rent, "rentMonthMax" as top, "sfMin" as sf from listings where "businessId" = $1 order by id`, [bizId]);
    expect(l).toEqual([{ id: bullet.id, off: true, rent: null, top: null, sf: 1200 }, { id: suite.id, off: false, rent: null, top: null, sf: 1200 }, { id: s17.id, off: false, rent: 2.95, top: 2.95, sf: 1200 }]);
    // The rent taken off is kept on its line of the record of changes.
    const lines = await rows<{ kind: string; op: string; before: Record<string, unknown> | null }>(`select kind, op, before from "recordChanges" where "businessId" = $1 and "recordId" = $2 and kind = 'market_listing' order by id`, [bizId, suite.id]);
    expect(lines.some((x) => JSON.stringify(x.before ?? {}).includes("8.75")), JSON.stringify(lines)).toBe(true);
    expect((await inAccount(bizId, () => samePlan(bizId, b.id))).readingsOff).toEqual([]);
  });
});
