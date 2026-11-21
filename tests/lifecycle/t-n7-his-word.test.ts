/**
 * HIS OWN WORD IS SAID AS HIS WHEN A CHANGE WOULD WRITE OVER IT (pass 2, N7, 10-21, trace 4117: the same file read again proposed
 * its $2.92 Modified Gross over the 3.05 NNN he had said in chat, held change #53227, and the reply called his value "an error").
 * No model. Expected: the change is held, its line names the value as what he said and on what day, and that it stands unless he
 * says to change it; his value stays on file.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, one, tool } from "./helpers";

describe("N7: his own word", () => {
  it("is named as his on a change that would write over it, and stays", async () => {
    const { bizId } = await newBusiness("n7");
    await tool(bizId, "change_record", { kind: "market_listing", op: "create", patch: { address: "100 El Paseo Real", zip: "94070", town: "San Carlos", space: "200A", sfMin: 1361, sfMax: 1361 } }, "100 El Paseo Real 200A is 1,361 SF");
    const id = (await one<{ id: number }>(`select id from listings where "businessId" = $1`, [bizId])).id;
    const held = await tool(bizId, "change_record", { kind: "market_listing", targetId: id, op: "update", patch: { sfMin: 1300, sfMax: 1300 }, reason: "the file says 1,300 SF" }, "Import all the spaces from this leasing report");
    expect(held.held, held.text).toBe(true);
    const today = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", month: "long", day: "numeric", year: "numeric" }).format(new Date());
    expect(held.text).toContain(`1361 is what you said on ${today}`);
    expect(held.text).toContain("Your word stands unless you say to change it.");
    expect(Number((await one<{ sfMin: number }>(`select "sfMin" from listings where id = $1`, [id])).sfMin)).toBe(1361);
  });
});
