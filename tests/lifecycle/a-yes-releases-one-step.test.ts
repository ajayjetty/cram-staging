/**
 * A YES IS FOR ONE HELD STEP, WITH THE WORDS IT WAS HELD WITH.
 *
 * Two steps wait for a yes on one account and one on another. Through the real approve route: a yes runs the one it names and
 * leaves the other waiting; a second yes runs nothing again; a yes cannot reach another account's step; and what runs is what
 * was stored when it was held.
 */
import { afterAll, describe, expect, it } from "vitest";
import { inAccount, newBusiness, one, rawSql, rows } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("a yes", () => {
  it("runs only the step it names, once, as it was held", async () => {
    const { appRouter } = await import("../../server/routers");
    const { getUserById } = await import("../../server/db");
    const { saveHeldStep } = await import("../../server/heldSteps");
    const a = await newBusiness("yes-a");
    const b = await newBusiness("yes-b");
    const hold = (bizId: number, name: string) => inAccount(bizId, () => saveHeldStep(bizId, {
      tool: "new_client", args: { name, kind: "person", company: [], samePerson: [false] }, said: `add ${name}`, why: "asked", shown: `Add ${name}`, fromConversation: false,
    }));
    const first = (await hold(a.bizId, "Ione Farrow")) as number;
    const second = (await hold(a.bizId, "Tobin Reyes")) as number;
    const theirs = (await hold(b.bizId, "Sable Quint")) as number;
    const status = async (id: number) => (await one<{ status: string }>(`select status from "aiTasks" where id = $1`, [id])).status;
    const named = async (bizId: number, name: string) => (await rows(`select id from customers where "businessId" = $1 and name = $2`, [bizId, name])).length;
    const caller = appRouter.createCaller({ req: { headers: {}, cookies: {} } as never, res: { setHeader() {}, cookie() {} } as never, user: (await getUserById(a.userId)) as never }) as any;

    await caller.tasks.approve({ taskId: first });
    expect(await named(a.bizId, "Ione Farrow")).toBe(1);
    // The other step has not moved.
    expect(await named(a.bizId, "Tobin Reyes")).toBe(0);
    expect(await status(second)).toBe("awaiting_approval");

    // A second press runs nothing again.
    const again = await caller.tasks.approve({ taskId: first });
    expect(again.success).toBe(false);
    expect(await named(a.bizId, "Ione Farrow")).toBe(1);

    // Another account's step cannot be answered from here.
    await expect(caller.tasks.approve({ taskId: theirs })).rejects.toThrow();
    expect(await status(theirs)).toBe("awaiting_approval");
    expect(await named(b.bizId, "Sable Quint")).toBe(0);
  });
});
