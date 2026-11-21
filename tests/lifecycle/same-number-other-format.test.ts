/**
 * ONE PHONE NUMBER WRITTEN THREE WAYS IS ONE NUMBER.
 *
 * A contact holds a number. A second contact is then given the same number in two other formats. Each time the app must
 * notice it is the first contact's number: it names that contact, and the second contact does not quietly end up holding
 * the same line.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const idIn = (text: string) => Number(text.match(/#(\d+)/)?.[1]);
const digits = (v: string | null) => (v ?? "").replace(/\D/g, "").slice(-10);

describe("one phone number, three formats", () => {
  it("a number already on a contact is recognised in another format", async () => {
    const { bizId } = await newBusiness("same-number");
    const add = async (name: string) => idIn((await tool(bizId, "new_client", { name, kind: "person", company: [], samePerson: [false] }, `add ${name}`)).text);
    const vera = await add("Vera Holt");
    const first = await tool(bizId, "change_record", { kind: "contact", targetId: vera, op: "update", patch: { phone: "650-555-0142", stated: ["phone"] } }, "Vera's number is 650-555-0142");
    expect(first.text, first.text).toContain("Vera Holt");
    expect(digits((await one<{ phone: string }>(`select phone from customers where id = $1`, [vera])).phone)).toBe("6505550142");

    const abel = await add("Abel Thorne");
    for (const written of ["(650) 555-0142", "+1 650 555 0142"]) {
      const out = await tool(bizId, "change_record", { kind: "contact", targetId: abel, op: "update", patch: { phone: written, stated: ["phone"] } }, `Abel's number is ${written}`);
      // It is Vera's number: she is named, and Abel does not take it.
      expect(out.text, `${written}: ${out.text}`).toContain("Vera Holt");
      const holders = await rows<{ id: number; phone: string | null }>(`select id, phone from customers where "businessId" = $1 and "deletedAt" is null`, [bizId]);
      expect(holders.filter((h) => digits(h.phone) === "6505550142").map((h) => h.id), written).toEqual([vera]);
    }
  });
});
