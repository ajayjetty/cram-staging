/**
 * THE FIXED WORD LISTS GROW, PER BUSINESS (item 10, the owner's yes 10-21: N5's "No" and "Unknown" were refused on all 39 suites
 * of #450; his V2 file prints "Absolute Net" and "Percentage Rent" as lease bases, 66 suites each). No model. Expected:
 *  - a listing said in chat at "Absolute Net" is kept with that basis; the word is kept for his business with where it was first
 *    used and when; a search for it finds the listing; another business does not have the word;
 *  - an all-in budget against a basis whose meaning is not stored says "basis not known, expenses unconfirmed" and is never
 *    counted as within it; once what the tenant pays is stated on the word (change_record), its costs are added like NNN's;
 *  - the list's own bases keep their meaning (NNN adds costs; Full Service does not; Modified Gross is not known).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("item 10: open word lists", () => {
  it("a new basis is kept, searched and given a meaning", async () => {
    const { bizId } = await newBusiness("i10");
    const { bizId: other } = await newBusiness("i10b");
    const made = await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "1550 El Paseo Real", zip: "94063", town: "Redwood City", space: "100A", sfMin: 2000, sfMax: 2000, rentMonthMin: 3, rentMonthMax: 3, leaseBasis: "Absolute Net" } }, "1550 El Paseo Real 100A, 2,000 SF at $3.00 absolute net");
    const l = await one<{ id: number; leaseBasis: string }>(`select id, "leaseBasis" from listings where "businessId" = $1`, [bizId]);
    expect(l.leaseBasis, made.text).toBe("Absolute Net");
    const w = await one<{ id: number; list: string; firstKind: string; firstRecordId: number; createdAt: string }>(`select id, list, "firstKind", "firstRecordId", "createdAt" from "vocabularyWords" where "businessId" = $1 and value = 'Absolute Net'`, [bizId]);
    expect({ list: w.list, firstKind: w.firstKind, firstRecordId: w.firstRecordId }).toEqual({ list: "lease_basis_said", firstKind: "market_listing", firstRecordId: l.id });
    expect(w.createdAt).toBeTruthy();
    expect((await rows(`select id from "vocabularyWords" where "businessId" = $1`, [other])).length).toBe(0);
    const found = (await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "leaseBasis", op: "eq", value: "Absolute Net" }] }, "the absolute net ones")).text;
    expect(found).toContain(`"id":${l.id}`);

    const { basisMeaningsOf, tenantPaysCosts } = await import("../../server/verticals/realestate/basisMeaning");
    const { resolveOptions } = await import("../../server/verticals/realestate/scoreWork");
    const { withBusinessScope } = await import("../../server/tenant");
    const budget = [{ attribute: "monthlyBudget", required: 10000, allIn: true, direction: "lower" }] as never;
    const option = (opex?: number) => [{ label: "1550 El Paseo Real", attributes: { sizeSf: 2000, rentPerSf: 3, _basis: "Absolute Net", leaseStructure: "Absolute Net", ...(opex != null ? { opexPerSf: opex } : {}) } }] as never;
    const before = await withBusinessScope(bizId, () => basisMeaningsOf(bizId));
    expect(tenantPaysCosts(before.get("Absolute Net"))).toBe("unknown");
    const unknown = resolveOptions(option(1.2), budget, "month", true, undefined, before);
    expect(unknown.structureNotes.get("1550 El Paseo Real")).toBe("Absolute Net: basis not known, expenses unconfirmed");
    expect(unknown.allInUnknown.has("1550 El Paseo Real")).toBe(true);

    // He says what it means: the tenant pays everything. Through the word's own door.
    const said = await tool(bizId, "change_record", { kind: "vocabulary_word", targetId: w.id, op: "update", patch: { tenantPaysTaxes: true, tenantPaysInsurance: true, tenantPaysCommonArea: true, tenantPaysStructure: true, said: "absolute net: the tenant pays every cost of the building" } }, "absolute net means the tenant pays everything");
    if ((said as { held?: boolean }).held) { const { answerHeld } = await import("./helpers"); await answerHeld(bizId, "yes"); }
    const after = await withBusinessScope(bizId, () => basisMeaningsOf(bizId));
    expect(after.get("Absolute Net"), said.text).toEqual({ taxes: true, insurance: true, commonArea: true, structure: true });
    const known = resolveOptions(option(1.2), budget, "month", true, undefined, after);
    expect(known.structureNotes.has("1550 El Paseo Real")).toBe(false);
    const opt = (option(1.2) as unknown as Array<{ attributes: Record<string, unknown> }>);
    resolveOptions(opt as never, budget, "month", true, undefined, after);
    expect(String(opt[0].attributes.monthlyBudget)).toContain("$8,400 a month all-in implied (($3.00/SF/mo base + $1.20/SF/mo Absolute Net charges) × 2,000 SF)");

    expect([tenantPaysCosts(after.get("NNN")), tenantPaysCosts(after.get("Full Service")), tenantPaysCosts(after.get("Modified Gross"))]).toEqual(["yes", "no", "unknown"]);
  });
});
