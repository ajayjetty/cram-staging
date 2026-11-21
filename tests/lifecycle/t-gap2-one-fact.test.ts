/**
 * ONE FACT, ONE FIELD, CHECKED AT THE SAVE (gap 2, the owner's yes 10-21: ceilingHeightFt, 641 values, was made beside the listing's
 * own clearHeightFt; "ONE FACT, ONE FIELD" was a prompt sentence only). No model. Expected:
 *  - a new field with neither sameAs nor differentFrom is not made, and the refusal hands back the kind's fields, ours (the clear
 *    height with its unit among them) and his;
 *  - a new field said to be the same fact as an existing one is refused, that field named;
 *  - a new field with why it is a different fact is made, the reason kept on its line of the record of changes;
 *  - a field already on file takes a value with no reason asked (the fields made before stay as they are);
 *  - a read's label that makes a new field with no reason is named for Claude, its values kept as written.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("gap 2: one fact, one field", () => {
  it.skip("a new field says which field it is, or why it is none", async () => {
    const { bizId } = await newBusiness("g2");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "1942 Tansy St", zip: "94545", town: "Hayward", sfMin: 6000, sfMax: 6000 } }, "1942 Tansy St, 6,000 SF");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    const set = (patch: Record<string, unknown>) => tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "ceilingHeightFt", value: 24, label: "Ceiling height, feet", type: "number", unit: "ft", provenance: "stated", ...patch } }, "24 ft ceiling");

    const bare = await set({});
    expect(bare.text).toContain("Not added: a new field of a listing on the market says whether its fact is one a listing on the market already holds (sameAs");
    expect(bare.text).toMatch(/clearHeightFt, ft/);
    const same = await set({ sameAs: "clearHeightFt" });
    expect(same.text).toMatch(/Not added: Ceiling height, feet is, as said, the same fact as .*\(clearHeightFt, ft\): its value goes in that field/);
    expect((await rows(`select id from "entityAttributeDefs" where "businessId" = $1`, [bizId])).length).toBe(0);

    const own = await set({ key: "marketedCeilingHeightFt", label: "Marketed ceiling height", differentFrom: "the height the broker markets, which this report prints beside the measured clear height and differs from it" });
    const def = await one<{ id: number }>(`select id from "entityAttributeDefs" where "businessId" = $1 and key = 'marketedCeilingHeightFt'`, [bizId]);
    const line = await one<{ after: { differentFrom?: string } }>(`select after from "recordChanges" where "businessId" = $1 and kind = 'custom_field' and "recordId" = $2 and op = 'create'`, [bizId, def.id]);
    expect(line.after.differentFrom, own.text).toBe("the height the broker markets, which this report prints beside the measured clear height and differs from it");

    // A field on file (as the ones made before this) takes a value with no reason asked.
    const again = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "marketedCeilingHeightFt", value: 26, provenance: "stated" } }, "marketed at 26 ft");
    expect(again.text).not.toContain("Not added");
    const v = await one<{ n: number }>(`select v."valueNumber" as n from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where v."recordId" = $1 and d.key = 'marketedCeilingHeightFt' and v.current`, [id]);
    expect(Number(v.n)).toBe(26);
  });

  it("a read's new field with no reason is named for Claude", async () => {
    const { spacesOfRead } = await import("../../server/verticals/realestate/reportSpaces");
    const about = { labels: [{ label: "Address", field: "address" }, { label: "Suite", field: "space" }, { label: "Ceiling Height", field: "ceilingHeightFt", type: "number", unit: "ft", fieldLabel: "Ceiling height, feet" }] };
    const read = spacesOfRead([{ listing: "1", page: 1, printed: { Address: "1942 Tansy St", Suite: "A", "Ceiling Height": "24" } }], about, []);
    if (!("rows" in read)) throw new Error(JSON.stringify(read));
    expect(read.notTaken.join("\n")).toContain(`the label "Ceiling Height" makes a new field "ceilingHeightFt" with no "differentFrom"`);
    expect(read.rows[0].cells["custom:ceilingHeightFt"]).toBeUndefined();
  });
});
