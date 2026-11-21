/**
 * A FIGURE IS NEVER KEPT AS WORDS, FROM CHAT (the owner's #73, 10-21, trace 3961: "900A has 450A electrical service instead of
 * 400A, update the listing" became a new text field "Electrical Service" = "450A 208V three-phase" beside the listing's typed
 * powerAmps 400). No model: the calls Claude made, sent as made. Expected, written here from this test's own data:
 *  - the trace's patch is refused, nothing held and nothing kept; the reason names powerAmps, the figure field on file;
 *  - the right patch {powerAmps: 450} waits for his yes, then reads back 450 in its own typed field, no second field made;
 *  - query_records powerAmps >= 450 finds 900A only;
 *  - query_records describe lists powerAmps; change_record's description says a text field is declared textByNature;
 *  - add_field and set_field of a new text field without textByNature are refused the same way; with it, the words are kept.
 */
import { describe, expect, it } from "vitest";
import { answerHeld, newBusiness, one, rows, tool } from "./helpers";

const data = (t: string) => JSON.parse(t.split("\n")[0]) as { rows?: Array<{ id: number }>; refused?: string[] };

describe("#73: a figure from chat goes in its figure field, never a new text field", () => {
  it("refused naming powerAmps; powerAmps 450 kept and found", async () => {
    const { bizId } = await newBusiness("t73");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "900A Industrial Rd", zip: "94070", town: "San Carlos", sfMin: 5000, sfMax: 5000 } }, "900A Industrial Rd has 5,000 SF");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "12 Elm St", zip: "94070", town: "San Carlos", sfMin: 1200, sfMax: 1200 } }, "12 Elm St has 1,200 SF");
    const l900 = await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '900A Industrial Rd'`, [bizId]);
    const elm = await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '12 Elm St'`, [bizId]);
    const added = await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "powerAmps", label: "Power (amps)", type: "integer", unit: "amps", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "it has 400 amp service");
    expect(added.text).toContain("Added a new field");
    for (const [id, amps] of [[l900.id, 400], [elm.id, 200]]) {
      const s = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "powerAmps", value: amps, provenance: "stated" } }, `${amps} amps`);
      expect(s.text, s.text).toContain(String(amps));
    }
    const amps = async () => (await rows<{ v: string }>(`select v."valueNumber"::text as v from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId" where d."businessId" = $1 and d.key = 'powerAmps' and v."recordId" = $2 and v."current"`, [bizId, l900.id])).map((r) => Number(r.v));
    const defs = async () => (await rows<{ key: string }>(`select key from "entityAttributeDefs" where "businessId" = $1 order by key`, [bizId])).map((d) => d.key);
    expect(await amps()).toEqual([400]);

    // describe lists the field on file by its key, beside the listing's own facts.
    const described = (await tool(bizId, "query_records", { kind: "market_listing", describe: true }, "what fields does a listing have")).text;
    expect(described).toContain("powerAmps");
    const spec = JSON.stringify((await import("../../server/records/change")).changeRecordSpec(await (async () => (await import("../../server/tenant")).withBusinessScope(bizId, async () => (await import("../../server/verticalModule")).recordsFor(bizId)))()));
    expect(spec).toContain("textByNature");

    // 1. The trace's patch, as Claude sent it: refused, the reason naming the figure field on file.
    const trace = await tool(bizId, "change_record", { kind: "market_listing", targetId: l900.id, op: "update", patch: { electricalService: { type: "text", label: "Electrical Service", value: "450A 208V three-phase", differentFrom: "a fact of the test's own that no field holds" } } }, "900A has 450A electrical service instead of 400A, update the listing");
    expect(trace.held ?? false, trace.text).toBe(false);
    expect(trace.text).toContain("powerAmps (Power (amps), integer, amps)");
    expect(trace.text).toContain("textByNature");
    expect(await defs()).toEqual(["powerAmps"]);
    expect((await rows(`select id from "recordChanges" where "businessId" = $1 and status = 'pending'`, [bizId])).length).toBe(0);

    // 2. The right patch: written at once (his word, 10-21), 450 in its own field.
    const right = await tool(bizId, "change_record", { kind: "market_listing", targetId: l900.id, op: "update", patch: { powerAmps: 450 } }, "900A has 450A electrical service instead of 400A, update the listing");
    if (right.held) await answerHeld(bizId, "yes");
    expect(await amps()).toEqual([450]);
    expect(await defs()).toEqual(["powerAmps"]);

    // 3. Found by its typed figure.
    const found = data((await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "powerAmps", op: "gte", value: 450 }] }, "which listings have 450 amps or more")).text);
    expect(found.rows?.map((r) => r.id), JSON.stringify(found)).toEqual([l900.id]);

    // 4. The same rule on add_field and set_field; words by nature, marked, are kept.
    const af = await tool(bizId, "change_record", { kind: "market_listing", op: "add_field", patch: { key: "electricalService", label: "Electrical Service", type: "text", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "add electrical service");
    expect(af.text).toContain("powerAmps (Power (amps), integer, amps)");
    const sf = await tool(bizId, "change_record", { kind: "market_listing", targetId: l900.id, op: "set_field", patch: { key: "electricalService", label: "Electrical Service", type: "text", value: "450A 208V three-phase", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "450A 208V three-phase");
    expect(sf.text).toContain("powerAmps (Power (amps), integer, amps)");
    expect(await defs()).toEqual(["powerAmps"]);
    const words = await tool(bizId, "change_record", { kind: "market_listing", targetId: l900.id, op: "set_field", patch: { key: "signage", label: "Signage", type: "text", textByNature: true, value: "Monument sign on the street side", provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "it has a monument sign on the street side");
    expect(words.text, words.text).toContain("Monument sign on the street side");
    expect(await defs()).toEqual(["powerAmps", "signage"]);
  });
});
