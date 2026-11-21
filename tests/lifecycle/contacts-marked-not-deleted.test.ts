/**
 * A CONTACT TAKEN OFF THE LIST OR MERGED IS MARKED, NEVER DELETED.
 *
 * Removing a contact keeps its row (its email, number and history) with a "taken off" mark, and the contact no longer
 * shows in a read. Merging two entries for one person keeps the duplicate's row, marked as merged into the kept one,
 * and the kept one takes the email the duplicate had. Nothing is lost that could not be brought back.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const idIn = (text: string) => Number(text.match(/#(\d+)/)?.[1]);
const add = async (bizId: number, name: string) => {
  const out = await tool(bizId, "new_client", { name, kind: "person", company: [], samePerson: [false] }, `add ${name}`);
  expect(out.text, out.text).toContain("is in your contacts");
  return idIn(out.text);
};

describe("contacts are marked, never deleted", () => {
  it("a removed contact keeps its row and leaves the list", async () => {
    const { bizId } = await newBusiness("marked-remove");
    const { withBusinessScope } = await import("../../server/tenant");
    const { removeContact } = await import("../../server/contacts");
    const id = await add(bizId, "Corwin Hale");
    await rows(`update customers set email = 'corwin.hale@example.com' where id = $1`, [id]);
    const out = await withBusinessScope(bizId, () => removeContact(bizId, id, { said: "take Corwin Hale off my list" }));
    expect(out.ok).toBe(true);
    const row = await one<{ name: string; email: string; removedAt: Date | null }>(`select name, email, "deletedAt" as "removedAt" from customers where id = $1`, [id]);
    expect(row.name).toBe("Corwin Hale");
    expect(row.email).toBe("corwin.hale@example.com");
    expect(row.removedAt).not.toBeNull();
    const read = await tool(bizId, "query_records", { kind: "contact" });
    expect(read.text).not.toContain("Corwin Hale");
  });

  it("a merged duplicate keeps its row, marked as merged into the kept contact", async () => {
    const { bizId } = await newBusiness("marked-merge");
    const { withBusinessScope } = await import("../../server/tenant");
    const { mergeContacts } = await import("../../server/contacts");
    const keep = await add(bizId, "Imogen Sayer");
    const dup = await add(bizId, "Imogen Sayers");
    await rows(`update customers set email = 'imogen.sayer@example.com' where id = $1`, [dup]);
    await withBusinessScope(bizId, () => mergeContacts(bizId, keep, dup, { said: "they are the same person, keep Imogen Sayer" }));
    const kept = await one<{ email: string | null; removedAt: Date | null }>(`select email, "deletedAt" as "removedAt" from customers where id = $1`, [keep]);
    const gone = await one<{ mergedIntoId: number | null; removedAt: Date | null }>(`select "mergedIntoId", "deletedAt" as "removedAt" from customers where id = $1`, [dup]);
    expect(kept.email).toBe("imogen.sayer@example.com");
    expect(kept.removedAt).toBeNull();
    expect(gone.mergedIntoId).toBe(keep);
    expect(await rows(`select id from customers where "businessId" = $1`, [bizId])).toHaveLength(2);
  });

  it("two people with the same name are never joined without being asked", async () => {
    const { bizId } = await newBusiness("same-name");
    await add(bizId, "Rosa Alvarez");
    // The same name again, with no word on whether it is the same person: nobody is added and nobody is changed.
    const asked = await tool(bizId, "new_client", { name: "Rosa Alvarez", kind: "person", company: [], samePerson: [] }, "add Rosa Alvarez");
    expect(asked.text).not.toContain("is in your contacts (#");
    expect(await rows(`select id from customers where "businessId" = $1 and name = 'Rosa Alvarez'`, [bizId])).toHaveLength(1);
    // Said to be someone new: a second, separate contact.
    const second = await tool(bizId, "new_client", { name: "Rosa Alvarez", kind: "person", company: [], samePerson: [false] }, "a different Rosa Alvarez");
    expect(second.text, second.text).toContain("is in your contacts");
    const both = await rows<{ id: number; mergedIntoId: number | null }>(`select id, "mergedIntoId" from customers where "businessId" = $1 and name = 'Rosa Alvarez'`, [bizId]);
    expect(both).toHaveLength(2);
    expect(both.every((r) => r.mergedIntoId == null)).toBe(true);
  });
});
