/**
 * THE SHORTLIST KEEPS THE REPORT ITS RANKING USED, WITH ITS DATE (build-1031 W5; 0198). No model. Expected, from this test's own data:
 * one space listed by two reports, "Fremont Oct 4.pdf" (as of 2026-10-04, 7,764 SF at $1.85, "Immediately") and "Fremont Oct 27.pdf"
 * (as of 2026-10-27, the same space at $1.95, "Immediately"):
 *  - ranked from the Oct 4 report: kept from that report only (files, fromDocumentIds, sourceAsOf 2026-10-04); the row's figures are
 *    that report's ($1.85) and its availability is said as of the Oct 4, 2026 report, never "free Oct 27";
 *  - read back, the ranking says "from Fremont Oct 4.pdf, as of Oct 4, 2026";
 *  - no report named: each space's latest report by its own date, chosen by code (Rule 6), the Oct 27 one, and the answer says so;
 *  - a space the named report does not list: refused, nothing kept.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool, upload } from "./helpers";

describe("W5: the shortlist's source is the report the ranking used", () => {
  it("keeps the named report, its date and its own figures", async () => {
    const { bizId } = await newBusiness("w5");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const at = (r: Record<string, unknown>) => ({ zip: "94538", town: "Fremont", address: "40620 Gazetteer Cir", space: "40620-40459", sfMin: 7764, sfMax: 7764, leaseStructure: "IG", leaseBasis: "IG", availability: "Immediately", ...r });
    const put = async (name: string, f: Record<string, unknown>, when: string) => {
      const doc = (await upload(bizId, name, Buffer.from(name), "text/plain")).id;
      await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: name, newerWins: true }, new Date(when), [{ key: identityOf(at(f) as never), fields: at(f) as never }]));
      return doc;
    };
    const oct4 = await put("Fremont Oct 4.pdf", { rentMin: 1.85, rentMax: 1.85, rentMonthMin: 1.85, rentMonthMax: 1.85, rentUnit: "month", rentQuoteUnit: "usd_per_sf_per_month", availableBy: "2026-10-04" }, "2026-10-04T12:00:00Z");
    await put("Fremont Oct 27.pdf", { rentMin: 1.95, rentMax: 1.95, rentMonthMin: 1.95, rentMonthMax: 1.95, rentUnit: "month", rentQuoteUnit: "usd_per_sf_per_month", availableBy: "2026-10-27" }, "2026-10-27T12:00:00Z");
    const listingId = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    const other = (await upload(bizId, "other.pdf", Buffer.from("other"), "text/plain")).id;
    await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Northgate Works" }, sizeMinSf: 5000, sizeMaxSf: 8000, areas: ["Fremont"],
      said: "Northgate Works needs 5,000 to 8,000 SF in Fremont", stated: ["sizeMinSf", "sizeMaxSf", "areas"] } }, "Northgate Works needs 5,000 to 8,000 SF in Fremont");
    const searchId = (await one<{ id: number }>(`select id from searches where "businessId" = $1`, [bizId])).id;
    const shortlist = (reports?: number[]) => tool(bizId, "change_record", { kind: "client_search", targetId: searchId, op: "shortlist",
      patch: { listings: [{ id: listingId, why: "7,764 SF in Fremont" }], ...(reports ? { reports } : {}) } }, "shortlist from the Oct 4 report");
    const kept = () => rows(`select id from "searchRankings" where "businessId" = $1`, [bizId]);

    const none = await shortlist();
    expect(JSON.stringify(none)).toContain("shortlist is kept, 1 space, from Fremont Oct 27.pdf, as of Oct 27, 2026 (each space's latest report)");
    expect(await kept()).toHaveLength(1);
    const notIn = await shortlist([other]);
    expect(JSON.stringify(notIn)).toContain(`Not in the report you ranked from (#${other}): #${listingId} 40620 Gazetteer Cir`);
    expect(await kept()).toHaveLength(1);

    const out = await shortlist([oct4]);
    const k = await one<{ files: string; fromDocumentIds: number[]; sourceAsOf: string }>(`select files, "fromDocumentIds", "sourceAsOf"::text as "sourceAsOf" from "searchRankings" where "businessId" = $1 and "supersededAt" is null`, [bizId]);
    expect(k).toEqual({ files: "Fremont Oct 4.pdf", fromDocumentIds: [oct4], sourceAsOf: "2026-10-04" });
    const row = await one<{ facts: string }>(`select r.facts from "searchRankingRows" r join "searchRankings" k on k.id = r."rankingId" where r."businessId" = $1 and k."supersededAt" is null and r."removedAt" is null`, [bizId]);
    console.log(`W5 row: ${row.facts}`);
    expect(row.facts).toContain("$1.85");
    expect(row.facts).toContain("available Immediately as of the Oct 4, 2026 report");
    expect(row.facts).not.toContain("Oct 27");
    // RULE 6 (the desk 10-30): a later read of the shortlist's space, with no report named, is read from the report the shortlist kept,
    // and names only it; a read that also holds a space not on the shortlist is not pinned.
    const read = async (args: Record<string, unknown>) => JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", ...args }, "x")).text.split("\n\n")[0]) as { rows: Array<{ id: number; fields: Record<string, { value: unknown }> }> };
    const own = await read({ ids: [listingId] });
    expect(own.rows[0].fields.lastFileName.value).toBe("Fremont Oct 4.pdf");
    expect(own.rows[0].fields.rentMonthMin.value).toBe(1.85);
    // The test's uploads print no report date, so the newest file's day is not on file on the row (Rule 4), never another day.
    expect(own.rows[0].fields.lastFileDay).toBeUndefined();
    expect(JSON.stringify(own)).not.toContain("Oct 27");
    const flyer = (await upload(bizId, "40610 flyer.pdf", Buffer.from("flyer"), "text/plain")).id;
    await withBusinessScope(bizId, () => writeFileRows(bizId, { id: flyer, fileName: "40610 flyer.pdf", newerWins: true }, new Date("2026-10-27T12:00:00Z"),
      [{ key: identityOf(at({ address: "40610 Gazetteer Cir", space: "40600", sfMin: 5104, sfMax: 5104 }) as never), fields: at({ address: "40610 Gazetteer Cir", space: "40600", sfMin: 5104, sfMax: 5104 }) as never }]));
    const notShortlisted = (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '40610 Gazetteer Cir'`, [bizId])).id;
    const both = await read({ ids: [listingId, notShortlisted] });
    expect(both.rows.find((r) => r.id === listingId)!.fields.lastFileName.value).toBe("Fremont Oct 27.pdf");
    const { readKept } = await import("../../server/verticals/realestate/rankingKept");
    expect((await withBusinessScope(bizId, () => readKept(bizId, searchId)))!.files).toBe("Fremont Oct 4.pdf, as of Oct 4, 2026");
    // The kept shortlist's own line names the Oct 4 report only (the read-back below it names the earlier ranking it replaced).
    expect(String((out as { text: string }).text).split("\n")[0]).toBe("Northgate Works's shortlist is kept, 1 space, from Fremont Oct 4.pdf, as of Oct 4, 2026:");
  });
});
