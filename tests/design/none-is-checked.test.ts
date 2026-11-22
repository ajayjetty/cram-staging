/**
 * A CLAIM OF "NONE" IS CHECKED AGAINST WHAT THE TURN'S READS FOUND (server/judgmentCheck.ts).
 *
 * The model reads a reply into typed claims. This test hands in those claims and proves what code does with them: a claim
 * of none passes only when a read of the turn returned the typed label "none". Whether a real model reads a sentence into
 * the right claim is not proven here; that needs the eval set and a model key.
 */
import { describe, expect, it } from "vitest";
import { rejectionsFromClaims, type ReplyClaim } from "../../server/judgmentCheck";

const none = (sentence: string, records: string[] = []): ReplyClaim => ({ judgment: "none", stance: "stated", saysZero: true, sentence, records });

describe("a claim of none", () => {
  it("is rejected when no read of the turn found none", () => {
    expect(rejectionsFromClaims("There are no deals.", [none("There are no deals.")], []).map((r) => r.judgment)).toEqual(["none"]);
  });
  it("passes when a read of the turn returned the label none", () => {
    expect(rejectionsFromClaims("There are no deals.", [none("There are no deals.")], [{ label: "none" } as never])).toEqual([]);
  });
  it("is rejected when the read found none of a different kind", () => {
    expect(rejectionsFromClaims("No tours.", [none("No tours.", ["tours"])], [{ label: "none", names: ["deals"] } as never])).toHaveLength(1);
  });
  it("rejects a claim of sent when the turn's label is held, and passes it when the label is sent", () => {
    const sent: ReplyClaim = { judgment: "sent", stance: "stated", sentence: "I sent it.", records: [] };
    expect(rejectionsFromClaims("I sent it.", [sent], [{ label: "held" } as never])).toHaveLength(1);
    expect(rejectionsFromClaims("I sent it.", [sent], [{ label: "sent" } as never])).toEqual([]);
  });
  it("is no claim when the reader did not read the sentence as saying zero", () => {
    expect(rejectionsFromClaims("You have 9 contacts.", [{ ...none("You have 9 contacts."), saysZero: false }], [])).toEqual([]);
  });
  it("passes a reply that claims nothing", () => {
    expect(rejectionsFromClaims("Here are the three spaces.", [], [])).toEqual([]);
  });
});
