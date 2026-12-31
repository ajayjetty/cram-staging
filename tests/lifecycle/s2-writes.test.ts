/**
 * STEP 2, WRITING (the owner's order 10-21): change_record is the path that creates a record from what he said. Expected values
 * are written here from the contract and the call, never from running another path: an offer he announces is made by
 * change_record kind offer, op create, through the offer's store, with its line on the record of changes, read back by
 * query_records, undone by answer_changes; a value of the wrong type is refused and nothing is made.
 */
import { describe, expect, it } from "vitest";
import { answerHeld, newBusiness, one, rows, tool } from "./helpers";

/** query_records' first line is the typed result, wrapped in data for a rows read. */
function readRows(text: string): Array<{ id: number; fields: Record<string, { value: unknown }> }> {
  const p = JSON.parse(text.split("\n")[0]) as { data?: { rows?: Array<{ id: number; fields: Record<string, { value: unknown }> }> }; rows?: Array<{ id: number; fields: Record<string, { value: unknown }> }> };
  return (p.data?.rows ?? p.rows ?? []) as Array<{ id: number; fields: Record<string, { value: unknown }> }>;
}

describe("step 2: change_record creates", () => {
  it("an offer he announces, made, read back, undone", async () => {
    const { bizId } = await newBusiness("s2-offer");
    const made = await tool(bizId, "change_record", { kind: "offer", op: "create", patch: { title: "Weekend cake offer", value: "20% off cakes", audience: "new", endsAt: "2026-10-11T23:59:59-07:00", status: "active" } }, "we're doing 20% off cakes this weekend for new customers");
    // The offer's create waits for his yes on the held card and writes nothing before it.
    expect(made.held, made.text).toBe(true);
    expect(await rows(`select id from offers where "businessId" = $1`, [bizId])).toHaveLength(0);
    const yes = await answerHeld(bizId, "yes");
    expect(`${made.text}\n${yes}`).not.toMatch(/can't|never went|Nothing was changed/);
    const o = await one<{ id: number; title: string; value: string; audience: string; status: string; endsAt: Date }>(`select id, title, value, audience, status, "endsAt" from offers where "businessId" = $1`, [bizId]);
    expect(o).toMatchObject({ title: "Weekend cake offer", value: "20% off cakes", audience: "new", status: "active" });
    // 23:59:59 at -07:00 on Oct 11 is 06:59:59 UTC on Oct 12.
    expect(new Date(o.endsAt).toISOString()).toBe("2026-10-12T06:59:59.000Z");
    const line = await rows<{ id: number; kind: string }>(`select id, kind from "recordChanges" where "businessId" = $1 and "recordId" = $2`, [bizId, o.id]);
    expect(line.length).toBeGreaterThanOrEqual(1);
    const read = readRows((await tool(bizId, "query_records", { kind: "offer", select: ["title", "value", "audience", "status"] }, "my offers")).text);
    expect(read.map((r) => r.id)).toEqual([o.id]);
    expect(read[0].fields.value.value).toBe("20% off cakes");
    expect(made.text).toMatch(/change #\d+/);
    // Undone by the store's own undo of the applied change (answer_changes runs it in the chat): the offer is taken off, never wiped.
    const { undoLast } = await import("../../server/records/change");
    const { recordsFor } = await import("../../server/verticalModule");
    const { withBusinessScope } = await import("../../server/tenant");
    const applied = await one<{ id: number }>(`select id from "recordChanges" where "businessId" = $1 and kind = 'offer' and "recordId" = $2 and status = 'applied' order by id desc limit 1`, [bizId, o.id]);
    const undone = await withBusinessScope(bizId, async () => undoLast(bizId, await recordsFor(bizId), applied.id));
    expect(undone).not.toMatch(/can't|never went|Nothing was changed/);
    expect(await rows(`select id from offers where "businessId" = $1 and "withdrawnAt" is null`, [bizId])).toEqual([]);
    expect((await rows(`select id from offers where "businessId" = $1`, [bizId])).length).toBe(1);
  });

  it("a part not of its type is not taken and is said; the parts that fit are made (rule 3)", async () => {
    const { bizId } = await newBusiness("s2-bad");
    const out = await tool(bizId, "change_record", { kind: "offer", op: "create", patch: { title: "Spring special", audience: "everyone" } }, "spring special for everyone");
    // The held card names the part the form refused; his yes keeps the part that fits (the name).
    expect(out.text).toMatch(/Not taken, because it was not in the form it takes: for/);
    expect(out.held, out.text).toBe(true);
    expect(await rows(`select id from offers where "businessId" = $1`, [bizId])).toHaveLength(0);
    const yes = await answerHeld(bizId, "yes");
    expect(`${out.text}\n${yes}`).not.toMatch(/Nothing was changed/);
    expect(await rows(`select title from offers where "businessId" = $1`, [bizId])).toEqual([{ title: "Spring special" }]);
  });

  it("nothing he said fits: nothing is made", async () => {
    const { bizId } = await newBusiness("s2-none");
    const out = await tool(bizId, "change_record", { kind: "offer", op: "create", patch: { audience: "everyone" } }, "an offer for everyone");
    expect(out.text).toMatch(/Nothing was/);
    expect(await rows(`select id from offers where "businessId" = $1`, [bizId])).toEqual([]);
  });
});
