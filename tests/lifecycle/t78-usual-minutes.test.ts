/**
 * HOW LONG HIS REPORTS USUALLY TAKE, FROM WHEN HE SENT THEM (the owner's #78, 10-21: the panel said "about 1 minute" while reads
 * took 4 to 6; job 3007's start was written again at its save, 15:10:17, 0.7 s before its end). Two finished reads, made 5 and
 * 4 minutes before they ended, their start rows set to their end as 3007's was: usually 4 to 5 minutes.
 */
import { describe, expect, it } from "vitest";
import { newBusiness, rows } from "./helpers";

describe("#78: the usual read time counts from the file sent", () => {
  it("4 to 5 minutes, whatever the start row says", async () => {
    const { bizId } = await newBusiness("t78");
    for (const min of [5, 4]) {
      await rows(`insert into jobs ("businessId", kind, label, status, result, "createdAt", "startedAt", "finishedAt") values ($1, 'document', 'Reading a report', 'done', '{"listingsSaved": 12}'::jsonb, now() - make_interval(mins => $2), now() - interval '1 second', now())`, [bizId, min]);
    }
    const { withBusinessScope } = await import("../../server/tenant");
    const { usualMinutes } = await import("../../server/verticals/realestate/reportBatch");
    expect(await withBusinessScope(bizId, () => usualMinutes(bizId))).toEqual({ low: 4, high: 5 });
  });
});
