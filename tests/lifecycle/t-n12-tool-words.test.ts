/**
 * WHAT THE TOOLS SAY IS WHAT IS ON FILE (pass 2, N12, 10-21: wrong statements in replies, each traced to the tool's words). No
 * model. Expected:
 *  - trace 4120: a held change to a field of his names the value on file before it, never "nothing" (#222104 held 800 amps,
 *    the line read "power amps nothing → 400", the reply said the suite's power was blank).
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("N12: the tools' words", () => {
  it("4120: a correction keeps the value on file before it on the line of changes, never nothing", async () => {
    const { bizId } = await newBusiness("n12a");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "659 Broadway", zip: "94063", town: "Redwood City", sfMin: 1941, sfMax: 1941 } }, "659 Broadway, 1,941 SF");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "set_field", patch: { key: "powerAmps", value: 800, provenance: "stated" } }, "800 amps");
    // Since 10-21 his correction is written at once (no held card); the value before it stays on its line of the record of changes.
    const saved = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "update", patch: { sfMin: 2000, sfMax: 2000, powerAmps: 400 } }, "it is 2,000 SF and 400 amps now");
    expect(saved.held ?? false, saved.text).toBe(false);
    expect(saved.text).not.toMatch(/power[^,]*nothing/i);
    const ch = await one<{ before: { powerAmps: number | null }; after: { powerAmps: number | null } }>(
      `select before, after from "recordChanges" where "businessId" = $1 and kind = 'market_listing' and "recordId" = $2 and patch->>'powerAmps' = '400' order by id desc limit 1`, [bizId, id]);
    expect([Number(ch.before.powerAmps), Number(ch.after.powerAmps)], saved.text).toEqual([800, 400]);
  });
});

describe("N12: a task's row", () => {
  it("4133: names the deal it is on when asked with no select", async () => {
    const { bizId } = await newBusiness("n12b");
    const client = await tool(bizId, "new_client", { name: "Halden Optics", kind: "company", company: [], samePerson: [false] }, "Halden Optics");
    const clientId = Number(client.text.match(/#(\d+)/)?.[1]);
    expect(Number.isInteger(clientId), client.text).toBe(true);
    const { OPEN_DEAL_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/roundTools");
    const facts = Object.fromEntries(OPEN_DEAL_FACT_NAMES.map((k) => [k, [] as unknown[]]));
    const opened = await tool(bizId, "open_deal", { clientId: [clientId], clientSaid: [], kind: "tenant_rep", listingIds: [], facts }, "open a deal for Halden");
    const dealId = Number(opened.text.match(/"dealId":(\d+)/)?.[1]);
    expect(Number.isInteger(dealId), opened.text).toBe(true);
    const { withBusinessScope } = await import("../../server/tenant");
    const { createTask } = await import("../../server/taskStore");
    await withBusinessScope(bizId, () => createTask(bizId, { title: "Call Priya about the rent", status: "pending", dealId } as never));
    const task = await one<{ id: number; dealId: number }>(`select id, "dealId" from tasks where "businessId" = $1 and title = 'Call Priya about the rent'`, [bizId]);
    expect(task.dealId).toBe(dealId);
    const text = (await tool(bizId, "query_records", { kind: "task", limit: 100 }, "my follow-ups")).text;
    const parsed = JSON.parse(text.split("\n")[0]) as { data?: { rows: Array<{ id: number; fields: Record<string, { value: unknown }> }> }; rows?: Array<{ id: number; fields: Record<string, { value: unknown }> }> };
    const rows = parsed.data?.rows ?? parsed.rows!;
    const row = rows.find((r) => r.id === task.id)!;
    expect(row.fields.dealId?.value, JSON.stringify(row)).toBe(dealId);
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
  it("4053: the result names a selected field none of these rows holds and what they do hold", async () => {
    const { bizId } = await newBusiness("n12d");
    for (const [address, h] of [["486 Broadway, Belmont", 18], ["676 Main Street, Belmont", 24]] as const) {
      await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address, zip: "94002", town: "Belmont", sfMin: 900, sfMax: 900, clearHeightFt: h } }, `${address}, ${h} ft clear`);
    }
    // Listings are read by their #ids (or by address/space): read the two Belmont listings by id and ask for a column they leave empty.
    const ids = (await rows<{ id: number }>(`select id from listings where "businessId" = $1 and town = 'Belmont' order by id`, [bizId])).map((r) => r.id);
    expect(ids.length).toBe(2);
    const text = (await tool(bizId, "query_records", { kind: "market_listing", ids, select: ["address", "dockDoors"] }, "dock doors on these Belmont listings")).text;
    const parsed = JSON.parse(text.split("\n")[0]) as { data?: { rows: unknown[]; noneHold?: string[]; alsoOnFile?: Array<{ field: string; records: number }> }; rows?: unknown[]; noneHold?: string[]; alsoOnFile?: Array<{ field: string; records: number }> };
    const out = parsed.data ?? parsed;
    expect(out.rows!.length, text).toBe(2);
    // dockDoors is a field of the kind that both rows leave empty; their clear height is on file on both.
    expect(out.noneHold).toEqual(["dockDoors"]);
    expect(out.alsoOnFile?.find((f) => f.field === "clearHeightFt")?.records, text).toBe(2);
  });
});
