/**
 * ONE DEAL PER SUITE, NOT PER BUILDING (the owner's #57, 10-21, trace 3938: a third shortlisted space, 633 Lorimer, was refused
 * because the client had a Suite 637 deal on the same building; the 637 deal was then switched to it, two suites in one deal
 * and one letter). No model. Expected: Suite 637 and Suite 633 at 633-637 Lorimer St are two deals for the client; Suite 637
 * again is pointed to its deal, nothing opened.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, rows, tool } from "./helpers";

describe("#57: a deal per suite", () => {
  it("two suites, two deals; the same suite again is the one on file", async () => {
    const { bizId } = await newBusiness("t57");
    await tool(bizId, "change_record", { kind: "contact", op: "add", patch: { name: "Redwood Kitchen Group", stated: ["name"] } }, "Redwood Kitchen Group");
    const clientId = (await one<{ id: number }>(`select id from customers where "businessId" = $1 and name = 'Redwood Kitchen Group'`, [bizId])).id;
    const open = (suite: string) => tool(bizId, "change_record", { kind: "deal", op: "open_deal", patch: { kind: "tenant_rep", clientId, title: `Redwood Kitchen Group at 633-637 Lorimer St Suite ${suite}`, address: "633-637 Lorimer St", city: "San Carlos", suite, stated: ["address", "city", "suite"] } }, `open a deal for Redwood Kitchen Group on Suite ${suite}`);
    const first = await open("637");
    const second = await open("633");
    const live = await rows<{ id: number; suite: string | null }>(`select id, suite from deals where "businessId" = $1 order by id`, [bizId]);
    expect(live.map((d) => d.suite), `${first.text}\n${second.text}`).toEqual(["637", "633"]);
    const again = await open("637");
    expect(again.text).toContain(`already has an open tenant rep deal on this suite, #${live[0].id}`);
    expect((await rows(`select id from deals where "businessId" = $1`, [bizId])).length).toBe(2);
  });
});
