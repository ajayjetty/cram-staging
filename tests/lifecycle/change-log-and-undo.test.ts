/**
 * EVERY CHANGE KEEPS WHAT WAS THERE BEFORE, AND CAN BE UNDONE.
 *
 * A value on a contact and a value on a building are each changed twice. The record of changes keeps, for each change,
 * the value before, the value after and the sentence that asked for it. Undoing the last change by its number puts the
 * earlier value back, and the undo is itself on the record. Nothing is replaced without a trace.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const idIn = (text: string) => Number(text.match(/#(\d+)/)?.[1]);
type Change = { id: number; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; said: string | null; status: string; undoesId: number | null };
/** Every line on the record of changes for one record of an account made for this test alone (the log names a kind by its table). */
const changesOf = (bizId: number, _kind: string, recordId: number) =>
  rows<Change>(`select id, op, before, after, said, status, "undoesId" from "recordChanges" where "businessId" = $1 and "recordId" = $2 and op <> 'add' order by id`, [bizId, recordId]);
/** Undo, as the chat does it: by the change's own number, never "the last one". */
const undo = async (bizId: number, change?: number): Promise<{ text: string }> => {
  // The chat's own loop runs its undo tool through this one function (server/records/change.ts undoLast).
  const { withBusinessScope } = await import("../../server/tenant");
  const { recordsFor } = await import("../../server/verticalModule");
  const { undoLast } = await import("../../server/records/change");
  return { text: await withBusinessScope(bizId, async () => undoLast(bizId, await recordsFor(bizId), change)) };
};

describe("the record of changes, and undo", () => {
  it("a contact's email: both changes are kept with before and after, and undo puts the earlier one back", async () => {
    const { bizId } = await newBusiness("undo-contact");
    const id = idIn((await tool(bizId, "new_client", { name: "Lisbet Okoro", kind: "person", company: [], samePerson: [false] }, "add Lisbet Okoro")).text);
    await tool(bizId, "change_record", { kind: "contact", targetId: id, op: "update", patch: { email: "lisbet@example.com", stated: ["email"] } }, "Lisbet's email is lisbet@example.com");
    await tool(bizId, "change_record", { kind: "contact", targetId: id, op: "update", patch: { email: "l.okoro@example.com", stated: ["email"] } }, "Lisbet's email is now l.okoro@example.com");
    expect((await one<{ email: string }>(`select email from customers where id = $1`, [id])).email).toBe("l.okoro@example.com");

    const log = (await changesOf(bizId, "contact", id)).filter((c) => c.status === "applied" && JSON.stringify(c.after ?? {}).includes("example.com"));
    // "undo that" with no number undoes nothing: the changes come back to choose from, each by its number.
    const vague = await undo(bizId);
    expect(vague.text, vague.text).toContain(`#${log[log.length - 1].id}`);
    expect((await one<{ email: string }>(`select email from customers where id = $1`, [id])).email).toBe("l.okoro@example.com");
    expect(log.length).toBeGreaterThanOrEqual(2);
    const last = log[log.length - 1];
    // The earlier value is on the line of the change that replaced it, with the sentence that asked.
    expect(JSON.stringify(last.before)).toContain("lisbet@example.com");
    expect(JSON.stringify(last.after)).toContain("l.okoro@example.com");
    expect(last.said ?? "").toContain("l.okoro@example.com");

    const undone = await undo(bizId, last.id);
    expect((await one<{ email: string }>(`select email from customers where id = $1`, [id])).email, undone.text).toBe("lisbet@example.com");
    // The undo is on the record too, pointing at the change it undid.
    const after = await changesOf(bizId, "contact", id);
    expect(after.some((c) => c.undoesId === last.id) || after.find((c) => c.id === last.id)?.status === "undone", JSON.stringify(after.map((c) => [c.id, c.op, c.status, c.undoesId]))).toBe(true);
  });

  it("a building's year built: the earlier value is kept and comes back on undo", async () => {
    const { bizId } = await newBusiness("undo-building");
    const made = await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address: "77 Scan Ave", city: "San Carlos", stated: ["address", "city"] } }, "we manage 77 Scan Ave");
    const id = idIn(made.text);
    await tool(bizId, "change_record", { kind: "property", targetId: id, op: "update", patch: { yearBuilt: 1980, stated: ["yearBuilt"] } }, "77 Scan Ave was built in 1980");
    await tool(bizId, "change_record", { kind: "property", targetId: id, op: "update", patch: { yearBuilt: 1984, stated: ["yearBuilt"] } }, "sorry, 1984");
    expect((await one<{ yearBuilt: number }>(`select "yearBuilt" from properties where id = $1`, [id])).yearBuilt).toBe(1984);
    const log = (await changesOf(bizId, "property", id)).filter((c) => c.status === "applied" && JSON.stringify(c.after ?? {}).includes("1984"));
    expect(log.length).toBeGreaterThanOrEqual(1);
    const last = log[log.length - 1];
    expect(JSON.stringify(last.before)).toContain("1980");
    await undo(bizId, last.id);
    expect((await one<{ yearBuilt: number }>(`select "yearBuilt" from properties where id = $1`, [id])).yearBuilt).toBe(1980);
  });

  it("a task's title: the earlier title is kept and comes back on undo", async () => {
    const { bizId } = await newBusiness("undo-task");
    const { withBusinessScope } = await import("../../server/tenant");
    const { createTask, writeTask } = await import("../../server/taskStore");
    const task = await withBusinessScope(bizId, () => createTask(bizId, { title: "Call the landlord" }, { said: "remind me to call the landlord" }));
    await withBusinessScope(bizId, () => writeTask(bizId, task.id, { title: "Call the landlord about the roof" }, { said: "make it about the roof" }));
    expect((await one<{ title: string }>(`select title from tasks where id = $1`, [task.id])).title).toBe("Call the landlord about the roof");
    const log = (await changesOf(bizId, "task", task.id)).filter((c) => c.status === "applied" && JSON.stringify(c.after ?? {}).includes("about the roof"));
    expect(log.length).toBeGreaterThanOrEqual(1);
    const last = log[log.length - 1];
    expect(JSON.stringify(last.before)).toContain("Call the landlord");
    const undone = await undo(bizId, last.id);
    expect((await one<{ title: string }>(`select title from tasks where id = $1`, [task.id])).title, undone.text).toBe("Call the landlord");
  });
});
