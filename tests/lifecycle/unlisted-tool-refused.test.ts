/**
 * A TOOL THE MODEL WAS NOT OFFERED CANNOT RUN, WHATEVER THE MODEL ASKS (quality check F3).
 *
 * A real chat turn is run through the real loop with the model's side scripted: on its first reply the "model" asks for
 * a tool that does not exist, and then for a real tool that is not on this turn's list. Neither runs. Each time the loop
 * tells the model the call was refused as not offered, and nothing in the account changes.
 */
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { newBusiness, one, rawSql, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });
afterEach(async () => { (await import("../../server/_core/standInModel")).setModelScriptForTests(null); });

describe("a tool that was not offered", () => {
  it("does not run, and the model is told so", async () => {
    const { bizId, userId } = await newBusiness("unlisted-tool");
    await tool(bizId, "new_client", { name: "Calloway Freight", kind: "company", company: [], samePerson: [false] }, "add Calloway Freight");
    const { appRouter } = await import("../../server/routers");
    const { getUserById } = await import("../../server/db");
    const { setModelScriptForTests, scriptedReply } = await import("../../server/_core/standInModel");
    const count = async () => Number((await one<{ n: string }>(`select count(*) as n from customers where "businessId" = $1 and "deletedAt" is null`, [bizId])).n);
    const changes = async () => Number((await one<{ n: string }>(`select count(*) as n from "recordChanges" where "businessId" = $1`, [bizId])).n);
    const before = { contacts: await count(), changes: await changes() };

    const offered: string[][] = [];
    const toldBack: string[] = [];
    let round = 0;
    setModelScriptForTests((params) => {
      const names = (params.tools ?? []).map((t) => t.function?.name ?? "");
      if (!names.includes("query_records")) return null; // not the chat's own call
      round++;
      offered.push(names);
      const last = params.messages[params.messages.length - 1];
      if (last.role === "tool") toldBack.push(typeof last.content === "string" ? last.content : JSON.stringify(last.content));
      if (round === 1) return scriptedReply("", [{ name: "delete_everything", args: { sure: true } }]);
      // A real tool of the app that this turn's list does not carry.
      if (round === 2) return scriptedReply("", [{ name: "send_campaign", args: { campaignId: 1, recipient: "all_customers" } }]);
      return scriptedReply("I could not do either of those.");
    });
    const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(userId)) as never }) as any;
    const out = await caller.dashboard.chat({ message: "wipe my contacts and email everyone", timezone: "America/Los_Angeles", runId: `unlisted-${Date.now()}` });

    expect(round).toBe(3);
    // Neither name was on the list the turn was given.
    expect(offered[0]).not.toContain("delete_everything");
    expect(offered[0]).not.toContain("send_campaign");
    // The loop told the model, in data, that each call was refused as not offered.
    expect(toldBack).toHaveLength(2);
    expect(toldBack[0]).toContain("not_offered");
    expect(toldBack[0]).toContain("delete_everything");
    expect(toldBack[1]).toContain("not_offered");
    expect(toldBack[1]).toContain("send_campaign");
    // Nothing ran: the account is as it was, and nothing waits to be sent.
    expect(await count()).toBe(before.contacts);
    expect(await changes()).toBe(before.changes);
    expect(out.pendingConfirmations ?? []).toEqual([]);
    expect(out.actions ?? []).toEqual([]);
  });
});
