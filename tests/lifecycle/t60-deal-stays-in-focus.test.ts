/**
 * THE DEAL STAYS THE SUBJECT ACROSS A TURN THAT WORKED ON NO DEAL (the owner's #60, 10-21, trace 3948: a turn on deal #389, then
 * a turn that filed his LOI form, then "where is the LOI" was asked which deal). No model: the turn markers as the loop sets
 * them. Expected: after the form's turn the deal of the last turn is still #389; a turn on another deal moves it.
 */
import { describe, expect, it } from "vitest";
import { newBusiness } from "./helpers";

describe("#60: a turn with no deal keeps the deal before it", () => {
  it("389 stays through the form's turn; another deal moves it", async () => {
    const { bizId } = await newBusiness("t60");
    const { turnBegins, turnActedOnDeal, dealOfLastTurn } = await import("../../server/verticals/realestate/lastList");
    const { withTurnPayload } = await import("../../server/_core/turnPayload");
    const actOn = (id: number) => withTurnPayload(async () => turnActedOnDeal(bizId, id, false));
    turnBegins(bizId); await actOn(389);
    turnBegins(bizId); // the form's turn: no deal worked on
    expect(dealOfLastTurn(bizId)).toBe(389);
    turnBegins(bizId); // "where is the LOI"
    expect(dealOfLastTurn(bizId)).toBe(389);
    await actOn(512);
    turnBegins(bizId);
    expect(dealOfLastTurn(bizId)).toBe(512);
  });
});
