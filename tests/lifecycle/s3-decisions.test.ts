/**
 * STEP 3, DECISIONS (the owner's order 10-21): the ranking and judging tools are gone; Claude judges from the rows query_records
 * returns. Expected values are written here from the seeded rows, never from the deleted code: who has not come in since a day,
 * whose plan ends inside a window, how many came in each week, and a deal's rounds in order. A play that read and judged (the
 * lapsed-customer radar) is pinned to the one read and goes to the loop told to use it.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, rows, tool } from "./helpers";

type Row = { id: number; label: string; fields: Record<string, { value: unknown }> };
const data = (t: string): { rows?: Row[]; groups?: Array<{ group: unknown; value: number }> } => {
  const p = JSON.parse(t.split("\n")[0]) as { data?: { rows?: Row[]; groups?: Array<{ group: unknown; value: number }> }; rows?: Row[]; groups?: Array<{ group: unknown; value: number }> };
  // A rows read is wrapped in data by the tool result; an aggregate is the typed result itself.
  return { rows: p.data?.rows ?? p.rows, groups: p.data?.groups ?? p.groups };
};

describe("step 3: decisions are Claude's, from rows", () => {
  it("who has gone quiet, whose plan ends soon, visits by week: each from typed conditions", async () => {
    const { bizId } = await newBusiness("s3");
    const ids: Record<string, number> = {};
    for (const [name, last, ends] of [["Jo Park", "2026-06-01T10:00:00-07:00", null], ["Ana Lee", "2026-10-15T10:00:00-07:00", "2026-11-05T00:00:00-08:00"], ["Sam Cho", "2026-09-30T10:00:00-07:00", "2027-02-01T00:00:00-08:00"]] as const) {
      // A new person is added by new_client (the strict client tool); change_record needs a contact already on file.
      const made = await tool(bizId, "new_client", { name, kind: "person", company: [], samePerson: [false] }, `add ${name}`);
      const id = Number(made.text.match(/#(\d+)/)?.[1]);
      expect(Number.isInteger(id), made.text).toBe(true);
      ids[name] = id;
      await rows(`update customers set "lastVisitDate" = $2, "membershipEndsAt" = $3 where id = $1`, [id, last, ends]);
    }
    // Gone quiet: no visit since 2026-08-01, in his zone. Expected: Jo Park only.
    const quiet = data((await tool(bizId, "query_records", { kind: "contact", where: [{ field: "lastVisitDate", op: "lt", value: "2026-08-01" }] }, "who's gone quiet")).text);
    expect(quiet.rows!.map((r) => r.id)).toEqual([ids["Jo Park"]]);
    // Plan ends from 2026-10-21 to 2026-11-20. Expected: Ana Lee only.
    const ending = data((await tool(bizId, "query_records", { kind: "contact", where: [{ field: "membershipEndsAt", op: "between", value: ["2026-10-21", "2026-11-20"] }] }, "who's up for renewal")).text);
    expect(ending.rows!.map((r) => r.id)).toEqual([ids["Ana Lee"]]);
    // Last visits by month, in his zone. Expected: June 1, September 1, October 1.
    const byMonth = data((await tool(bizId, "query_records", { kind: "contact", aggregate: { measure: "count", groupBy: "lastVisitDate", grain: "month" } }, "visits by month")).text);
    const months = byMonth.groups!.map((g) => [String(g.group).slice(0, 7), g.value]);
    expect(months).toEqual([["2026-06", 1], ["2026-09", 1], ["2026-10", 1]]);
  });

  it("a play that read and judged goes to the loop with the one read", async () => {
    const { goalStepRoute } = await import("../../server/goalStepTurn");
    const route = goalStepRoute({ id: 1, title: "Win back quiet customers" } as never, { n: 1, title: "Lapsed-customer radar", tacticKey: "lapsed-customer-radar" } as never);
    expect(route).toEqual({ via: "loop", useTool: "query_records" });
  });
});
