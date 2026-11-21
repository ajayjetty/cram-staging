/**
 * CHECK C: AN UPLOAD'S LISTINGS AGAINST THE READER'S OWN READING OF IT (the owner's yes, 10-21; uploadAgainstReading.ts). Read
 * only. Rows as a save leaves them, then made wrong on purpose. Expected, each named by its listing:
 *  - a value the reading states that the listing has none of: "lost" (sfMax);
 *  - a value the listing holds otherwise: "differs" (rentMonthMax: the space's $2.95 against the range top $3.50, D3);
 *  - a listing on a building at another address: "building" (2080 on the building at 2064, D5);
 *  - two spaces of the file written to one listing: "duplicate";
 *  - the read's counts against the readings on file: "count" (5 handed over, 3 on file);
 *  - a listing whose values all match: nothing said of it.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one } from "./helpers";
import { uploadAgainstReading } from "../../server/verticals/realestate/uploadAgainstReading";

describe("check C: an upload against its reading", () => {
  it("names each lost, differing, misplaced and doubled value by its listing", async () => {
    const { bizId } = await newBusiness("chkc");
    const doc = await one<{ id: number }>(`insert into "businessDocuments" ("businessId", "fileName", "extractedText") values ($1, 'Industrial-Q3.pdf', '') returning id`, [bizId]);
    const b2064 = await one<{ id: number }>(`insert into properties ("businessId", address, "addressKey") values ($1, '2064 Republic Ave', '2064 republic ave') returning id`, [bizId]);
    const listing = (address: string, sfMax: number | null, rentMax: number, propertyId: number) => one<{ id: number }>(
      `insert into listings ("businessId", "propertyKey", address, zip, "sfMin", "sfMax", "rentMonthMin", "rentMonthMax", "propertyId", "lastDocumentId", fields, "firstSeenAt", "lastSeenAt") values ($1, $2, $3, '94545', 6000, $4, 2.95, $5, $6, $7, '{}', now(), now()) returning id`,
      [bizId, `${address}#94545`, address, sfMax, rentMax, propertyId, doc.id]);
    const a = await listing("2064 Republic Ave", 6000, 2.95, b2064.id);
    const b = await listing("2080 Republic Ave", null, 3.5, b2064.id);
    const reading = (l: number, address: string, key = `${address}#94545`) => one(`insert into "listingHistory" ("businessId", "propertyKey", "documentId", "fileName", "observedAt", fields, address, zip, "sfMin", "sfMax", "rentMonthMin", "rentMonthMax", "listingId") values ($1, $2, $3, 'Industrial-Q3.pdf', now(), '{}', $4, '94545', 6000, 6000, 2.95, 2.95, $5) returning id`,
      [bizId, key, doc.id, address, l]);
    await reading(a.id, "2064 Republic Ave");
    await reading(b.id, "2080 Republic Ave");
    await reading(b.id, "2080 Republic Ave", "2080 Republic Ave#94545#Suite B");
    const c = await uploadAgainstReading(bizId, doc.id, { spacesRead: 5, rowsNotStored: 0 });
    const said = c.mismatches.map((m) => `${m.kind}${m.listingId ? ` #${m.listingId}` : ""}${m.field ? ` ${m.field}` : ""}`);
    expect([c.readings, c.listings]).toEqual([3, 2]);
    expect(said.sort()).toEqual([
      "count",
      `building #${b.id}`,
      `duplicate #${b.id}`,
      `lost #${b.id} sfMax`, `lost #${b.id} sfMax`,
      `differs #${b.id} rentMonthMax`, `differs #${b.id} rentMonthMax`,
    ].sort());
    expect(c.mismatches.find((m) => m.kind === "building")!.said).toContain("is on building");
    expect(c.mismatches.some((m) => m.listingId === a.id)).toBe(false);
  });
});
