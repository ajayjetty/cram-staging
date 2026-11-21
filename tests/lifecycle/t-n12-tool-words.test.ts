/**
 * WHAT THE TOOLS SAY IS WHAT IS ON FILE (pass 2, N12, 10-21: wrong statements in replies, each traced to the tool's words). No
 * model. Expected:
 *  - trace 4120: a held change to a field of his names the value on file before it, never "nothing" (#222104 held 800 amps,
 *    the line read "power amps nothing → 400", the reply said the suite's power was blank).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("N12: the tools' words", () => {
  it.skip("4120: a held change names his field's value on file", async () => {
    const { bizId } = await newBusiness("n12a");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "659 Broadway", zip: "94063", town: "Redwood City", sfMin: 1941, sfMax: 1941 } }, "659 Broadway, 1,941 SF");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "powerAmps", label: "Power (amps)", type: "integer", unit: "amps", value: 800, provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "800 amps");
    // Over his own word (he said 1,941 SF making it), so held, with his field beside it.
    const held = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "update", patch: { sfMin: 2000, sfMax: 2000, powerAmps: 400 } }, "it is 2,000 SF and 400 amps now");
    expect(held.held, held.text).toBe(true);
    expect(held.text).not.toMatch(/power[^,]*nothing →/i);
    expect(held.text).toMatch(/800 amps → 400/);
  });
});

describe("N12: a task's row", () => {
  it.skip("4133: names the deal it is on when asked with no select", async () => {
    const { bizId } = await newBusiness("n12b");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Halden Optics", stated: ["name"] } }, "Halden Optics");
    const client = await one<{ id: number }>(`select id from customers where "businessId" = $1`, [bizId]);
    await tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", title: "Halden Optics", clientId: client.id } }, "open a deal for Halden");
    const deal = await one<{ id: number }>(`select id from deals where "businessId" = $1`, [bizId]);
    const { withBusinessScope } = await import("../../server/tenant");
    const { createTask } = await import("../../server/taskStore");
    await withBusinessScope(bizId, () => createTask(bizId, { title: "Call Priya about the rent", status: "pending", dealId: deal.id } as never));
    const task = await one<{ id: number; dealId: number }>(`select id, "dealId" from tasks where "businessId" = $1 and title = 'Call Priya about the rent'`, [bizId]);
    expect(task.dealId).toBe(deal.id);
    const text = (await tool(bizId, "query_records", { kind: "task", limit: 100 }, "my follow-ups")).text;
    const out = JSON.parse(text.split("\n\n[For you")[0]) as { rows: Array<{ id: number; fields: Record<string, { value: unknown }> }> };
    const row = out.rows.find((r) => r.id === task.id)!;
    expect(row.fields.dealId?.value, JSON.stringify(row)).toBe(deal.id);
  });
});

describe("N12: whose move a deal is", () => {
  it("4133: our draft not sent is ours to send, never their move", async () => {
    const { dealNumbers } = await import("../../server/verticals/realestate/dealTerms");
    const ours = (status: string) => dealNumbers({ onTable: { authoredBy: "us", status, fullTerms: { purchasePrice: "$3,200,000" } as never }, agreed: null });
    expect(ours("draft")).toMatchObject({ turn: "yours", turnLabel: "Your draft, not sent" });
    expect(ours("sent")).toMatchObject({ turn: "theirs", turnLabel: "Their move" });
    expect(dealNumbers({ onTable: { authoredBy: "them", status: "draft", fullTerms: {} as never }, agreed: null })).toMatchObject({ turn: "yours", turnLabel: "Your move" });
  });
});

describe("N12: a field none of the rows holds", () => {
  it.skip("4053: the result names it and what these rows do hold", async () => {
    const { bizId } = await newBusiness("n12d");
    for (const [address, h] of [["486 Broadway, Belmont", 18], ["676 Main Street, Belmont", 24]] as const) {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, zip: "94002", town: "Belmont", sfMin: 900, sfMax: 900, clearHeightFt: h } }, `${address}, ${h} ft clear`);
    }
    // His field of another file, on another listing (as #447's "Ceiling height, feet" was).
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "1 Elsewhere Road", zip: "94002", town: "Belmont", sfMin: 500, sfMax: 500 } }, "1 Elsewhere Road");
    const other = (await one<{ id: number }>(`select id from listings where "businessId" = $1 and address = '1 Elsewhere Road'`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "market_listing", targetId: other, op: "set_field", patch: { key: "ceilingHeightFt", label: "Ceiling height, feet", type: "number", unit: "ft", value: 20, provenance: "stated", differentFrom: "a fact of the test's own that no field holds" } }, "20 ft ceiling");
    const text = (await tool(bizId, "query_records", { kind: "market_listing", where: [{ field: "town", op: "eq", value: "Belmont" }, { field: "address", op: "contains", value: "Belmont" }], select: ["address", "ceilingHeightFt"] }, "ceiling heights in Belmont")).text;
    const out = JSON.parse(text.split("\n\n[For you")[0]) as { rows: unknown[]; noneHold?: string[]; alsoOnFile?: Array<{ field: string; records: number }> };
    expect(out.rows.length, text).toBe(2);
    expect(out.noneHold).toEqual(["ceilingHeightFt"]);
    expect(out.alsoOnFile?.find((f) => f.field === "clearHeightFt")?.records, text).toBe(2);
  });
});
