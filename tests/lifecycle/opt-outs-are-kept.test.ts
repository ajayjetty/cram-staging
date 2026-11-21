/**
 * SOMEONE WHO ASKED NOT TO BE CONTACTED IS LEFT OUT, EVEN WITH A YES, AND A FAILED READ OF OPT-OUTS SENDS NOTHING.
 *
 * Two contacts are on file; one has said no to texts. The owner approves a text to each. The one who said no gets
 * nothing and is counted as left out; the other gets it. Then the list of opt-outs is made unreadable for a moment: a
 * send, approved, to someone who never opted out sends nothing, because "nobody has opted out" was not read.
 */
import { afterAll, describe, expect, it } from "vitest";
import { newBusiness, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const idIn = (text: string) => Number(text.match(/#(\d+)/)?.[1]);

describe("opt-outs are kept", () => {
  it("a person who said no is left out, and an unreadable opt-out list sends nothing", async () => {
    const { sendToContacts } = await import("../../server/sendDoor");
    const { setCustomerTexterForTests } = await import("../../server/customerText");
    const { withBusinessScope } = await import("../../server/tenant");
    const { bizId, userId, name } = await newBusiness("opt-outs");
    const add = async (who: string, phone: string) => {
      const id = idIn((await tool(bizId, "new_client", { name: who, kind: "person", company: [], samePerson: [false] }, `add ${who}`)).text);
      await tool(bizId, "change_record", { kind: "contact", targetId: id, op: "update", patch: { phone, stated: ["phone"] } }, `${who}: ${phone}`);
      return id;
    };
    const yes = await add("Casey Morgan", "650-555-0131");
    const no = await add("Avery Chen", "650-555-0132");
    await rows(`update customers set "optInSms" = false, "smsOptOutAt" = now() where id = $1`, [no]);
    expect(yes).not.toBe(no);

    const handed: string[] = [];
    setCustomerTexterForTests(async (to) => { handed.push(to); return { success: true, sid: "stand-in" }; });
    const send = (to: string) => withBusinessScope(bizId, () => sendToContacts({ id: bizId, name }, {
      approval: { by: "pressed", userId }, channel: "sms", to: [{ to }], compose: { text: () => "Your tour is confirmed.", plain: true },
    }));
    try {
      const refused = await send("650-555-0132");
      expect(refused.sent).toBe(0);
      expect(refused.leftOut).toBe(1);
      expect(refused.refused).toMatch(/asked not to be contacted/);
      // The same number written another way is still that person.
      const again = await send("+1 (650) 555-0132");
      expect(again.sent).toBe(0);
      expect(handed).toHaveLength(0);

      const went = await send("650-555-0131");
      expect(went.sent).toBe(1);
      expect(handed).toHaveLength(1);

      // The opt-out list cannot be read: nothing is sent, to anyone, yes or not.
      await rows(`alter table customers rename to customers__away`);
      let blocked;
      try { blocked = await send("650-555-0131"); }
      finally { await rows(`alter table customers__away rename to customers`); }
      expect(blocked.sent).toBe(0);
      expect(blocked.notRead).toBe(true);
      expect(handed).toHaveLength(1);
    } finally { setCustomerTexterForTests(null); }
  });
});
