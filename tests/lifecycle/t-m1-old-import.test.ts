/**
 * M1: THE COPIES AN OLD SERVER'S IMPORT WROTE ARE PAIRED WITH THEIR LISTING BY KEY (the owner's yes, 10-21; listingTwins.ts
 * oldImportPairs). Pure. Expected: a copy keyed "1 adrian ct|94010" (no identity part) pairs with the listing of the same upload
 * keyed "1 adrian ct|94010#||||", and takes nothing; one whose key two listings of its upload carry is left and named; a copy of
 * another upload's listing is not paired with it.
 */
import { describe, expect, it } from "vitest";
import { oldImportPairs } from "../../server/verticals/realestate/listingTwins";

const row = (id: number, propertyKey: string, lastDocumentId: number, address = "1 Adrian Ct") =>
  ({ id, propertyKey, address, lastDocumentId, firstSeenAt: new Date("2026-10-20T20:53:49Z"), removedAt: null, sameAsId: null, propertyId: null, fields: {} } as never);

describe("M1: the old import's copies", () => {
  it("pairs each by its key and upload, takes nothing, names the rest", () => {
    const plan = oldImportPairs([
      row(117212, "1 adrian ct|94010#||||", 429), row(117477, "1 adrian ct|94010", 429),
      row(117600, "1610 heron ct|94010#|A|||", 429, "1610 Heron Ct"), row(117601, "1610 heron ct|94010#|B|||", 429, "1610 Heron Ct"), row(117587, "1610 heron ct|94010", 429, "1610 Heron Ct"),
      row(120903, "1001 bell st|94070#|1|sublet|22500|22500", 432, "1001 Bell St"), row(121051, "1001 bell st|94070", 999, "1001 Bell St"),
    ]);
    expect(plan.pairs.map((p) => [p.kept.id, p.marked.id, p.fills])).toEqual([[117212, 117477, {}]]);
    expect(plan.unpaired.map((u) => [u.id, u.why])).toEqual([[117587, "2 listings of upload #429 have its key"], [121051, "no listing of upload #999 has its key"]]);
  });
});
