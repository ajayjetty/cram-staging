/** LEAD SCORING THROUGH THE TOOL, ON AN ACCOUNT'S OWN CONTACTS: too little history scores nothing; nothing is written either way. */
import { afterAll, describe, expect, it } from "vitest";
import { withJudgmentLabels } from "../../server/_core/judgmentLabels";
import { newBusiness, one, rawSql, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

describe("lead scoring", () => {
  it("with too little history, scores no lead, says why, and writes nothing", async () => {
    const { bizId } = await newBusiness("leads-few");
    for (let i = 0; i < 6; i++) await one(`insert into customers ("businessId", name, "createdAt") values ($1, $2, now() - interval '100 days') returning id`, [bizId, `Lead ${i}`]);
    const count = async () => Number((await one<{ n: string }>(`select count(*) n from "recordChanges" where "businessId" = $1`, [bizId])).n);
    const before = await count();
    const { result: out, labels } = await withJudgmentLabels(() => tool(bizId, "score_leads", {}));
    expect(out.text).toContain("No lead is scored");
    expect(out.text).toContain("Not enough leads with a known outcome");
    expect(out.text).toContain("with both converted and not converted among them");
    expect(out.text).not.toContain("won and lost");
    expect(labels.map((l) => [l.label, l.kind])).toEqual([["none", "lead"]]);
    expect(await count()).toBe(before);
  });
});
