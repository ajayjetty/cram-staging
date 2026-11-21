/**
 * A REPLY THAT SAYS "NONE" IS CHECKED AGAINST WHAT THE TURN'S READS FOUND (server/judgmentCheck.ts).
 *
 * "There are no deals" passes only when a read of this turn returned the typed label "none". When no read said so, the
 * reply is rejected, and the chat asks for it again from the results. Saying a thing is "not on file" is the unknown said
 * as unknown, and passes.
 */
import { describe, expect, it } from "vitest";
import { judgmentsNotLabeled } from "../../server/judgmentCheck";

describe("a reply that says none", () => {
  it("is rejected when no read of the turn found none", () => {
    for (const reply of ["There are no deals with this client.", "You have no contacts in Belmont.", "None of the spaces are available.", "No tours are booked."]) {
      const rejected = judgmentsNotLabeled(reply, []);
      expect(rejected.map((r) => r.judgment), reply).toContain("none");
    }
  });

  it("passes when a read of the turn returned the label none", () => {
    expect(judgmentsNotLabeled("There are no deals with this client.", [{ label: "none" } as never])).toEqual([]);
  });

  it("passes when the unknown is said as unknown", () => {
    for (const reply of ["There is no rent on file for that space.", "No parking count is stated in the report."]) {
      expect(judgmentsNotLabeled(reply, []), reply).toEqual([]);
    }
  });

  it("does not trip on a plain answer that denies nothing", () => {
    expect(judgmentsNotLabeled("Here are the three spaces in San Carlos.", [])).toEqual([]);
  });
});
