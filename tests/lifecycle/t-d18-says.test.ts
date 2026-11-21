/**
 * D18: A SEARCH'S WORDS, ONE PER SAY (the owner's yes, 10-21; search #1732's words got "[amended] ..." appended on a second write).
 * No model: the calls as Claude makes them. Expected: after a search is opened and a need added, "said" holds the first say's words,
 * "saidSays" each say's words in order, and no "[amended]" mark is anywhere.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("D18: words per say", () => {
  it("keeps each say's words as its own entry", async () => {
    const { bizId } = await newBusiness("d18");
    const first = "Wrenfield Coffee needs 2,500 to 3,500 SF of retail in San Carlos";
    await tool(bizId, "change_record", { kind: "client_search", op: "open", patch: { client: { name: "Wrenfield Coffee" }, sizeMinSf: 2500, sizeMaxSf: 3500, areas: ["San Carlos"], uses: ["retail"], said: first, stated: ["sizeMinSf", "sizeMaxSf", "areas", "uses"] } }, first);
    const id = (await one<{ id: number }>(`select id from searches where "businessId" = $1`, [bizId])).id;
    const second = "rent under $4.50 NNN";
    const out = await tool(bizId, "change_record", { kind: "client_search", targetId: id, op: "add", patch: { rentValue: 4.5, basis: "nnn", said: second, stated: ["rent", "basis"] } }, second);
    const s = await one<{ said: string; saidSays: string[] | null }>(`select said, "saidSays" from searches where id = $1`, [id]);
    expect(s, out.text).toEqual({ said: first, saidSays: [first, second] });
    expect(JSON.stringify(s)).not.toContain("[amended]");
  });
});
