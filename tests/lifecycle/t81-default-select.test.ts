/**
 * A QUERY WITH NO SELECT RETURNS EVERY FIELD EACH ROW HOLDS (the owner's #81, 10-21, trace 3967: 108 spaces came back with no size
 * or rent and Claude said they were not stated; build-1031 Rule 1B, one complete read per kind: a door saved on a listing was not in
 * the read). No model. Expected, from this test's data:
 *  - no select: each row carries its size, rent and availability; 900A its basis NNN and his added field power, 400 amps; 12 Elm,
 *    which states no basis and no power, carries neither; nothing is left to name elsewhere (no alsoOnFile);
 *  - select ["size"]: sfMin and sfMax.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, tool, upload } from "./helpers";

describe("#81 and Rule 1B: the read with no select is the whole record", () => {
  it("every field each row holds, his added ones too; none it does not hold", async () => {
    const { bizId } = await newBusiness("t81");
    const { withBusinessScope } = await import("../../server/tenant");
    const { writeFileRows } = await import("../../server/verticals/realestate/listingsTable");
    const { identityOf } = await import("../../server/verticals/realestate/listingRows");
    const doc = (await upload(bizId, "report.csv", Buffer.from("r"), "text/plain")).id;
    const rs = [
      { address: "900A Meridian Ave", zip: "94070", town: "San Carlos", sfMin: 2180, sfMax: 2180, rentMonthMin: 4.1, rentMonthMax: 4.1, leaseBasis: "NNN", availability: "Immediate" },
      { address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 1200, sfMax: 2400, rentMonthMin: 1.5, rentMonthMax: 1.75, availability: "30 Days" },
    ];
    await withBusinessScope(bizId, () => writeFileRows(bizId, { id: doc, fileName: "report.csv" }, new Date(), rs.map((f) => ({ key: identityOf(f as never), fields: f as never }))));
    await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "powerAmps", label: "Power (amps)", type: "integer", unit: "amps", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "power");
    const q = (await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "address", op: "contains", value: "900A" }] }, "x")).text;
    const id = (JSON.parse(q.split("\n")[0]) as { rows: Array<{ id: number }> }).rows[0].id;
    await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "powerAmps", value: 400, provenance: "stated" } }, "400 amps");
    const out = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing" }, "show me the spaces")).text.split("\n")[0]) as
      { rows: Array<{ fields: Record<string, { value: unknown }> }>; alsoOnFile?: Array<{ field: string; records: number }> };
    for (const r of out.rows) for (const k of ["sfMin", "sfMax", "rentMonthMin", "rentMonthMax", "availability"]) expect(Object.keys(r.fields)).toContain(k);
    expect(out.rows.map((r) => r.fields.sfMax.value).sort()).toEqual([2180, 2400]);
    const byAddress = new Map(out.rows.map((r) => [String((r.fields.address as { value: unknown }).value), r.fields] as const));
    expect(byAddress.get("900A Meridian Ave")!.leaseBasis.value).toBe("NNN");
    expect(byAddress.get("900A Meridian Ave")!.powerAmps.value).toBe(400);
    expect(Object.keys(byAddress.get("12 Elm St")!)).not.toContain("leaseBasis");
    expect(Object.keys(byAddress.get("12 Elm St")!)).not.toContain("powerAmps");
    expect(out.alsoOnFile).toBeUndefined();
    const size = JSON.parse((await tool(bizId, "query_records", { kind: "market_listing", select: ["size"] }, "sizes")).text.split("\n")[0]) as { rows: Array<{ fields: Record<string, unknown> }> };
    expect(Object.keys(size.rows[0].fields).sort()).toEqual(["sfMax", "sfMin"]);
  });
});
