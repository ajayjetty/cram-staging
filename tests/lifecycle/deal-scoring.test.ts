/**
 * DEAL SCORING THROUGH THE TOOL, ON AN ACCOUNT'S OWN DEALS (server/dealScoring.ts, capabilities/dealScore.ts).
 * With too little history it scores nothing and says why. With enough, where early showings predict a close, the open deal
 * with showings ranks above the one without. Either way it writes nothing.
 */
import { afterAll, describe, expect, it } from "vitest";
import { withJudgmentLabels } from "../../server/_core/judgmentLabels";
import { newBusiness, one, rawSql, rows, tool } from "./helpers";

afterAll(async () => { await rawSql().end({ timeout: 2 }); });

const DAY = 86_400_000;
const count = async (bizId: number) => Number((await one<{ n: string }>(`select count(*) n from "recordChanges" where "businessId" = $1`, [bizId])).n);
async function deal(bizId: number, i: number, o: { openedDaysAgo: number; showings: number; ended?: "won" | "lost"; closedAfterDays?: number }) {
  const opened = new Date(Date.now() - o.openedDaysAgo * DAY);
  const closed = o.ended ? new Date(opened.getTime() + (o.closedAfterDays ?? 40) * DAY) : null;
  const d = await one<{ id: number }>(`insert into deals ("businessId", kind, title, stage, "openedAt", "closedAt", outcome) values ($1, 'lease', $2, $3, $4, $5, $6) returning id`,
    [bizId, `Deal ${i}`, o.ended === "won" ? "won" : o.ended === "lost" ? "lost" : "touring", opened, closed, o.ended ?? null]);
  for (let k = 0; k < o.showings; k++) {
    const at = new Date(opened.getTime() + (2 + k * 3) * DAY);
    await rows(`insert into "dealShowings" ("businessId", "dealId", position, "showingNo", status, at, "recordedOn") values ($1, $2, $3, $3, 'held', $4, $5)`, [bizId, d.id, k + 1, at, at.toISOString().slice(0, 10)]);
  }
  return d.id;
}

describe("deal scoring", () => {
  it("with too little history, scores nothing and says why", async () => {
    const { bizId } = await newBusiness("score-few");
    for (let i = 0; i < 5; i++) await deal(bizId, i, { openedDaysAgo: 200 - i, showings: i % 3, ended: i % 2 ? "won" : "lost" });
    await deal(bizId, 99, { openedDaysAgo: 5, showings: 2 });
    const before = await count(bizId);
    const { result: out, labels } = await withJudgmentLabels(() => tool(bizId, "score_deals", {}));
    expect(out.text).toContain("No deal is scored");
    expect(out.text).toContain("Not enough finished deals (won or lost)");
    expect(out.text).toContain("with both won and lost among them");
    // The reply may say none are scored: the tool says it as a typed label.
    expect(labels.map((l) => [l.label, l.kind])).toEqual([["none", "deal"]]);
    expect(await count(bizId)).toBe(before);
  });

  it("with enough history, ranks the open deal with early showings first, from records only", async () => {
    const { bizId } = await newBusiness("score-many");
    let seed = 11; const r = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 80; i++) {
      const showings = Math.floor(r() * 4);
      await deal(bizId, i, { openedDaysAgo: 400 - i * 4, showings, ended: r() < 0.1 + showings * 0.27 ? "won" : "lost", closedAfterDays: 30 + Math.floor(r() * 30) });
    }
    const hot = await deal(bizId, 901, { openedDaysAgo: 20, showings: 3 });
    const cold = await deal(bizId, 902, { openedDaysAgo: 20, showings: 0 });
    const before = await count(bizId);
    const out = await tool(bizId, "score_deals", {});
    expect(out.text).toContain("most likely to close first");
    expect(out.text.indexOf(`#${hot}`)).toBeGreaterThan(-1);
    expect(out.text.indexOf(`#${hot}`)).toBeLessThan(out.text.indexOf(`#${cold}`));
    expect(out.text).toContain("never anything filled in after a deal ended");
    expect(await count(bizId)).toBe(before);
  });
});
