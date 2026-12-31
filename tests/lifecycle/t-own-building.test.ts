/**
 * A SPACE IS ONLY ON THE BUILDING AT ITS OWN ADDRESS (build-1031 Rule 1C; 0196, 0197). No model. Expected, from this test's own data:
 * one building on file, "500 Park Way" (a park the report prints one listing number for), and a file whose rows name that building
 * for two spaces:
 *  - "500 Park Way Suite 3": at the building's address, so on it, with its street key;
 *  - "9 Side St": at another address, so not on the park; the save names it and puts it on a building made at its own address
 *    (Rule 1C, the desk's ruling 10-30: a space always has its building), with none of the park's facts;
 *  - the database itself refuses a space put on a building at another address, and a building link with no street key.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, upload } from "./helpers";

describe("Rule 1C: a space on its own building only", () => {
  it("links the space at the building's address, leaves the other off it, and the database holds the rule", async () => {
    const { bizId } = await newBusiness("ownbldg");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const { propertyKey } = await import("../../server/verticals/realestate/identity");
    const park = (await one<{ id: number }>(`insert into properties ("businessId", address, "addressKey", city, "buildingSf") values ($1, '500 Park Way', $2, 'Fremont', 901618) returning id`,
      [bizId, propertyKey("500 Park Way", "Fremont")])).id;
    const at = (r: Record<string, unknown>) => ({ zip: "94538", town: "Fremont", ...r });
    const rs = [{ address: "500 Park Way Suite 3", sfMin: 5000, sfMax: 5000 }, { address: "9 Side St", sfMin: 5550, sfMax: 5550 }]
      .map((f) => ({ key: identityOf(at(f) as never), fields: at(f) as never, propertyId: park }));
    const doc = (await upload(bizId, "park.pdf", Buffer.from("park"), "text/plain")).id;
    const out = await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: "park.pdf" }, new Date("2026-10-29T12:00:00Z"), rs));
    const onFile = async (address: string) => one<{ propertyId: number | null; streetKey: string | null }>(`select "propertyId", "streetKey" from listings where "businessId" = $1 and address = $2`, [bizId, address]);
    expect(await onFile("500 Park Way Suite 3")).toEqual({ propertyId: park, streetKey: "500 park" });
    const side9 = await onFile("9 Side St");
    expect(side9.propertyId).not.toBe(park);
    expect(side9.streetKey).toBe("9 side");
    expect(await one<{ address: string; buildingSf: number | null }>(`select address, "buildingSf" from properties where id = $1`, [side9.propertyId])).toEqual({ address: "9 Side St", buildingSf: null });
    expect(out.notWritten.join("\n")).toContain("9 Side St in park.pdf: not put on the building at 500 Park Way, which is not at its address");
    console.log(`own building: ${JSON.stringify(out.notWritten)}`);

    const side = (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '9 Side St'`, [bizId])).id;
    // Each on one connection as the database's owner (the run's other files share these connections and may leave a role set).
    const asOwner = (q: string) => rawSql().begin(async (tx) => { await tx.unsafe("reset role"); return tx.unsafe(q, [park, side]); });
    await expect(asOwner(`update listings set "propertyId" = $1, "streetKey" = '9 side' where id = $2 returning id`)).rejects.toThrow(/listings_own_building_fk/);
    await expect(asOwner(`update listings set "propertyId" = $1, "streetKey" = null where id = $2 returning id`)).rejects.toThrow(/listings_building_has_street_key/);
  });
});

describe("Rule 1C: the upload's save puts each suite on the building at its own address", () => {
  it("a park's printed listing number over two addresses: the second suite gets its own building, none of the park's facts", async () => {
    const { bizId } = await newBusiness("ownsave");
    const { withBusinessScope } = await import("../../server/tenant");
    const { saveDocument } = await import("../../server/verticals/realestate/uploadV2/save");
    const { storedOf } = await import("../../server/verticals/realestate/uploadV2/handback");
    const t = (x: unknown, page = 32) => ({ value: x, unit: null, basis: null, raw: String(x), page });
    const flags: string[] = [];
    const park = storedOf("property", { page: 32, property_id: t("20"), address: t("47221-47233 Granite Blvd"), city: t("Fremont"), building_sf: { ...t(901618), unit: "sf" },
      extras: { description: t("The campus at 3500 Portal Blvd") } }, "test", flags);
    const suite = (address: string, sf: number) => storedOf("suite", { page: 32, property_id: t("20"), address: t(address), city: t("Fremont"), sf_min: { ...t(sf), unit: "sf" }, sf_max: { ...t(sf), unit: "sf" }, extras: {} }, "test", flags);
    const doc = (await upload(bizId, "report-a.pdf", Buffer.from("park"), "text/plain")).id;
    const saved = await withBusinessScope(bizId, () => saveDocument({ businessId: bizId, doc: { id: doc, fileName: "report-a.pdf" }, reportDate: "2026-10-29",
      suites: [suite("47221-47233 Granite Blvd", 12000), suite("48100 Granite Blvd", 5550)], fromFallback: [false, false], properties: [park], parserId: null, jobId: null }));
    const on = async (address: string) => one<{ building: string; buildingSf: number | null; extras: unknown; streetKey: string }>(
      `select p.address as building, p."buildingSf", p.extras, l."streetKey" from listings l join properties p on p.id = l."propertyId" where l."businessId" = $1 and l.address = $2`, [bizId, address]);
    // The street key is the street part of the address key (numbers and street name; the town is not in it).
    expect(await on("47221-47233 Granite Blvd")).toMatchObject({ building: "47221-47233 Granite Blvd", buildingSf: 901618, streetKey: "47221 47233 granite" });
    expect(await on("48100 Granite Blvd")).toEqual({ building: "48100 Granite Blvd", buildingSf: null, extras: null, streetKey: "48100 granite" });
    const said = saved.flags.join("\n");
    console.log(`own building, save: ${said}`);
    expect(said).toContain("at 48100 Granite Blvd: the report lists it under the building at 47221-47233 Granite Blvd; it is on the building at its own address, and that building's facts are not put on it");
  });
});
