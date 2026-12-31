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
  it("a new other fact says which fact on file it is, or why it is none", async () => {
    const { bizId } = await newBusiness("g2");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "1942 Tansy St", zip: "94545", town: "Hayward", sfMin: 6000, sfMax: 6000 } }, "1942 Tansy St, 6,000 SF");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    const set = (patch: Record<string, unknown>) => tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "ceilingHeightFt", value: 24, label: "Ceiling height, feet", type: "number", unit: "ft", provenance: "stated", ...patch } }, "24 ft ceiling");

    // A listing keeps the facts he adds among its other facts (extras, #93): a new key with neither sameAs nor differentFrom is not kept.
    const bare = await set({});
    expect(bare.text).toContain("Not kept, because it was not given in a form it takes:");
    expect(bare.text).toMatch(/sameAs/);
    expect(bare.text).toMatch(/differentFrom/);
    const before = await one<{ extras: Record<string, unknown> | null }>(`select extras from listings where id = $1`, [id]);
    expect(before.extras?.ceilingHeightFt).toBeUndefined();

    // Saying it is the same fact as a field the record holds turns it back naming that field; no shadow field is made.
    const same = await set({ sameAs: "clearHeightFt" });
    expect(same.text).toMatch(/clearHeightFt/);
    expect(same.text).toMatch(/Not kept|no other fact/);
    expect((await rows(`select id from "entityAttributeDefs" where "businessId" = $1`, [bizId])).length).toBe(0);

    // A key with why it differs is kept in the listing's extras, typed by its declaration.
    const own = await set({ key: "marketedCeilingHeightFt", label: "Marketed ceiling height", differentFrom: "the height the broker markets, which this report prints beside the measured clear height and differs from it" });
    expect(own.text).not.toMatch(/Not kept/);
    const kept = await one<{ extras: Record<string, { value: unknown; unit: string | null }> }>(`select extras from listings where id = $1`, [id]);
    expect(kept.extras.marketedCeilingHeightFt, own.text).toMatchObject({ value: 24, unit: "ft" });
    const line = await rows(`select id from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch ? 'extras' and patch->'extras' ? 'marketedCeilingHeightFt'`, [bizId, id]);
    expect(line.length, own.text).toBeGreaterThan(0);

    // A key on file takes a new value with no reason asked.
    const again = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "marketedCeilingHeightFt", value: 26, provenance: "stated" } }, "marketed at 26 ft");
    expect(again.text).not.toContain("Not added");
    const after = await one<{ extras: Record<string, { value: unknown }> }>(`select extras from listings where id = $1`, [id]);
    expect(Number(after.extras.marketedCeilingHeightFt.value)).toBe(26);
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
