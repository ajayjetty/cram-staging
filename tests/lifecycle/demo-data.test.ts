/**
 * THE DEMO DATA IS WHAT THE README AND THE HAND TEST SAY IT IS.
 *
 * The loader (scripts/setup/demoData.ts) runs on the throwaway database, through the app's own tools. Then the database
 * is read back: two accounts; in the first, 9 contacts (6 people with an example.com email and a 555-01xx number, 3 client
 * companies), 9 buildings, 10 spaces for lease and 3 client searches; in the second, one contact and nothing else. Every
 * email is on example.com and every phone number is a 555-01xx number, so nothing in the demo can be a real person's.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { one, rawSql, rows } from "./helpers";

let first = 0, second = 0;
let logins: Array<{ email: string; password: string; account: string }> = [];

beforeAll(async () => {
  process.env.DEMO_PASSWORD = "a-test-password-for-the-demo";
  const { loadDemoData, demoDataLoaded } = await import("../../scripts/setup/demoData");
  expect(await demoDataLoaded(process.env.DATABASE_URL!)).toBe(false);
  logins = await loadDemoData();
  expect(await demoDataLoaded(process.env.DATABASE_URL!)).toBe(true);
  first = (await one<{ id: number }>(`select b.id from businesses b join users u on u.id = b."userId" where u.email = 'demo@example.com'`)).id;
  second = (await one<{ id: number }>(`select b.id from businesses b join users u on u.id = b."userId" where u.email = 'second@example.com'`)).id;
});
afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const count = async (table: string, bizId: number) => Number((await one<{ n: string }>(`select count(*) as n from "${table}" where "businessId" = $1`, [bizId])).n);

describe("the demo data", () => {
  it("makes two logins that can sign in, with a hashed password", async () => {
    expect(logins.map((l) => l.email)).toEqual(["demo@example.com", "second@example.com"]);
    const bcrypt = (await import("bcryptjs")).default;
    for (const l of logins) {
      const u = await one<{ passwordHash: string; subscriptionStatus: string }>(`select "passwordHash", "subscriptionStatus" from users where email = $1`, [l.email]);
      expect(u.passwordHash).not.toContain(l.password);
      expect(await bcrypt.compare(l.password, u.passwordHash)).toBe(true);
      expect(u.subscriptionStatus).toBe("active");
    }
  });

  it("gives the first account 9 contacts, 9 buildings, 10 spaces and 3 searches", async () => {
    const contacts = await rows<{ name: string; email: string | null; phone: string | null }>(`select name, email, phone from customers where "businessId" = $1 order by id`, [first]);
    expect(contacts).toHaveLength(9);
    expect(contacts.filter((c) => c.email).length).toBe(6);
    expect(contacts.map((c) => c.name)).toEqual(expect.arrayContaining(["Dahlia Ferrante", "Ines Halloway", "Wrenfield Coffee", "Kestrel Robotics", "Larch Bakery"]));
    expect(await count("properties", first)).toBe(9);
    expect(await count("listings", first)).toBe(10);
    expect(await count("searches", first)).toBe(3);
  });

  it("gives the second account one contact and nothing else", async () => {
    const contacts = await rows<{ name: string }>(`select name from customers where "businessId" = $1`, [second]);
    expect(contacts.map((c) => c.name)).toEqual(["Wen Ashby"]);
    expect(await count("properties", second)).toBe(0);
    expect(await count("listings", second)).toBe(0);
    expect(await count("searches", second)).toBe(0);
  });

  it("holds only made-up contact details: example.com emails and 555-01xx numbers", async () => {
    const all = await rows<{ email: string | null; phone: string | null }>(`select email, phone from customers where "businessId" in ($1, $2)`, [first, second]);
    for (const c of all) {
      if (c.email) expect(c.email.endsWith("@example.com"), c.email).toBe(true);
      if (c.phone) expect(c.phone.replace(/\D/g, "").slice(-7, -2), c.phone).toBe("55501");
    }
    const users = await rows<{ email: string }>(`select email from users where email in ('demo@example.com', 'second@example.com')`);
    expect(users).toHaveLength(2);
  });
});
