/**
 * WHO MAY SAY YES TO A SEND (SEND_APPROVERS).
 *
 * By default any signed-in person of an account may approve a send. With SEND_APPROVERS=owner, only the account's owner
 * may: a member's press sends nothing and says who can, and the owner's press on the very same message sends it.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("who may approve a send", () => {
  it("a member's yes is refused when only the owner may approve, and stands otherwise", async () => {
    const { sendToContacts } = await import("../../server/sendDoor");
    const { setCustomerTexterForTests } = await import("../../server/customerText");
    const { withBusinessScope } = await import("../../server/tenant");
    const { bizId, userId: ownerId, name } = await newBusiness("approvers");
    const member = await one<{ id: number }>(`insert into users (email, "passwordHash", name, role) values ($1, 'not-a-hash', 'A Member', 'user') returning id`, [`member-${bizId}-${Date.now().toString(36)}@lifecycle.test`]);
    await one(`insert into "accountMembers" ("businessId", "userId", role, name, email) values ($1, $2, 'member', 'A Member', 'member@lifecycle.test') returning id`, [bizId, member.id]);

    const handed: string[] = [];
    setCustomerTexterForTests(async (to) => { handed.push(to); return { success: true, sid: "stand-in" }; });
    const press = (userId: number, to: string) => withBusinessScope(bizId, () => sendToContacts({ id: bizId, name }, {
      approval: { by: "pressed", userId }, channel: "sms", to: [{ to }], compose: { text: () => "Your tour is confirmed for Friday.", plain: true },
    }));
    const before = process.env.SEND_APPROVERS;
    try {
      process.env.SEND_APPROVERS = "owner";
      const byMember = await press(member.id, "+16505550121");
      expect(byMember.refused).toMatch(/only the owner can approve/);
      expect(byMember.sent).toBe(0);
      expect(handed).toHaveLength(0);
      const byOwner = await press(ownerId, "+16505550121");
      expect(byOwner.refused).toBeUndefined();
      expect(byOwner.sent).toBe(1);
      expect(handed).toEqual(["+16505550121"]);

      // The default: any signed-in person of the account may approve.
      delete process.env.SEND_APPROVERS;
      const open = await press(member.id, "+16505550122");
      expect(open.refused).toBeUndefined();
      expect(open.sent).toBe(1);
    } finally {
      setCustomerTexterForTests(null);
      if (before === undefined) delete process.env.SEND_APPROVERS; else process.env.SEND_APPROVERS = before;
    }
  });
});
