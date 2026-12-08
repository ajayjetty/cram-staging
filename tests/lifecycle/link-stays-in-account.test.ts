/**
 * A LINK POINTS AT A RECORD OF THE SAME ACCOUNT (the owner's yes, 12-08). The database's own links check that a row exists, not whose it
 * is: a contact tie in one account could be pointed at another account's contact through the store. Now every link a write gives is
 * looked up in the writing account first: one to another account's record is refused and nothing is written; one in the account goes.
 */
import { afterAll, expect, it } from "vitest";
import { newBusiness, one, rawSql, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

it("a link to another account's record is refused, on a new record and on a change; one in the account is kept", async () => {
  const a = await newBusiness("link-a"), b = await newBusiness("link-b");
  const contact = async (bizId: number, name: string) => Number((await tool(bizId, "new_client", { name, kind: "person", company: [], samePerson: [false] }, `add ${name}`)).text.match(/#(\d+)/)?.[1]);
  const a1 = await contact(a.bizId, "Ada Larch"), a2 = await contact(a.bizId, "Ada Birch"), theirs = await contact(b.bizId, "Bea Rowan");
  const { allContracts } = await import("../../server/entities/registry");
  const { storeOf } = await import("../../server/entities/store");
  const { withBusinessScope } = await import("../../server/tenant");
  const tie = ((await allContracts()) as Array<{ name: string }>).find((x) => x.name === "contact_tie")!;
  const asA = <T>(work: () => Promise<T>) => withBusinessScope(a.bizId, work);
  const make = (tiedContactId: number) => asA(() => storeOf(tie as never).create(a.bizId, { customerId: a1, tiedContactId, position: 1, ofCompany: false }, {}));

  const across = await make(theirs);
  expect(across.ok).toBe(false);
  expect((across as { refused: string }).refused).toContain(`#${theirs}`);
  expect((await one<{ n: number }>(`select count(*)::int as n from "contactTies" where "businessId" = $1`, [a.bizId])).n).toBe(0);

  const kept = await make(a2);
  expect(kept.ok, JSON.stringify(kept).slice(0, 200)).toBe(true);
  const id = (kept as { id: number }).id;
  const moved = await asA(() => storeOf(tie as never).update(a.bizId, id, { tiedContactId: theirs }, { domain: true }));
  expect(moved.ok).toBe(false);
  expect((await one<{ tiedContactId: number }>(`select "tiedContactId" from "contactTies" where id = $1`, [id])).tiedContactId).toBe(a2);
});
