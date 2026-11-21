/**
 * A CONTACT FILE OF 100 ROWS COMES IN WHOLE, AND EVERY ROW THAT DOES NOT IS NAMED WITH WHY.
 *
 * 100 made-up people are imported. Then a second file is imported with five rows: one new person, one already on file by
 * email, one already on file by the same phone number written another way, one with a bad email, and one person the
 * owner had taken off the list. Only the new person is added. Each of the other four is named with its reason. Nothing
 * is counted and dropped in silence.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const FIRST = ["Abel", "Brisa", "Corin", "Delphi", "Eamon", "Farah", "Gideon", "Hesper", "Ilse", "Jorah"];
const LAST = ["Ashdown", "Birchall", "Calloway", "Dunmore", "Everhart", "Fenwick", "Garrow", "Hollis", "Ingram", "Jessop"];
const person = (i: number) => ({
  name: `${FIRST[i % 10]} ${LAST[Math.floor(i / 10)]}`,
  email: `${FIRST[i % 10]}.${LAST[Math.floor(i / 10)]}@example.com`.toLowerCase(),
  phone: `650-555-01${String(i).padStart(2, "0")}`,
});

describe("importing a contact file", () => {
  it("imports 100 rows, and names every row it does not import", async () => {
    const { bizId, userId } = await newBusiness("contact-import");
    const { appRouter } = await import("../../server/routers");
    const { getUserById } = await import("../../server/db");
    const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: {} as never, user: (await getUserById(userId)) as never });
    const count = async () => Number((await one<{ n: string }>(`select count(*) as n from customers where "businessId" = $1 and "deletedAt" is null`, [bizId])).n);

    const rows = Array.from({ length: 100 }, (_, i) => person(i));
    const first = await caller.retention.importContacts({ rows });
    expect(first.imported, JSON.stringify(first.notImported).slice(0, 300)).toBe(100);
    expect(first.notImported).toEqual([]);
    expect(await count()).toBe(100);

    // The owner takes one person off the list; a later file must not bring them back.
    const { withBusinessScope } = await import("../../server/tenant");
    const { removeContact } = await import("../../server/contacts");
    const gone = await one<{ id: number }>(`select id from customers where "businessId" = $1 and email = $2`, [bizId, person(7).email]);
    await withBusinessScope(bizId, () => removeContact(bizId, gone.id, { anyway: true, said: "take them off my list" }));

    const second = await caller.retention.importContacts({ rows: [
      { name: "Quillon Marrowby", email: "quillon.marrowby@example.com", phone: "408-555-0100" },
      { name: "Abel Ashdown Again", email: person(0).email },
      { name: "Same Number", phone: "(650) 555-0103" },
      { name: "Bad Email", email: "not-an-email" },
      { name: person(7).name, email: person(7).email },
    ] });
    expect(second.imported, JSON.stringify(second.notImported)).toBe(1);
    expect(second.notImported.map((r) => [r.row, r.name])).toEqual([[2, "Abel Ashdown Again"], [3, "Same Number"], [4, "Bad Email"], [5, person(7).name]]);
    expect(second.notImported[0].why).toMatch(/already on file/);
    expect(second.notImported[1].why).toMatch(/already on file/);
    expect(second.notImported[2].why).toMatch(/not an email/);
    expect(second.notImported[3].why).toMatch(/taken off your list/);
    expect(await count()).toBe(100);
  });
});
