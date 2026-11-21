/**
 * THE GATED-ACTION POLICY, ONE PLACE (the owner, 10-23: "an explicit instruction for an internal change acts directly ('Marlow's
 * tour moved to Wednesday at 3' moves it). Only external sends (telling Priya) wait for my yes.").
 *
 * Every action declares what it does, typed, on its own declaration: a change to a record (server/records/types.ts OpSpec
 * `effect`) and a capability (server/capabilities/define.ts, from its tier and how it waits). This one function says, from that
 * typed effect alone, whether it waits for his yes. Nothing here, and nothing that calls it, reads his words (rule 4): the model
 * reads them and calls the action; the action's own declared effect decides.
 *
 *   internal   only his own records change (a booking moved, a stage set, a fact corrected, a record taken off and kept):
 *              made at once, said with what changed, undone by "undo that".
 *   outside    it reaches someone outside the firm, or what the public reads (an email, a text, a post, a page or an offer
 *              changed while customers read it, a send armed for later): held for his yes (rule 6), never made without it.
 *
 * One internal change waits as well: values that are not his word but Claude's reading of one of his files (a round read from
 * their counter), shown to him with the file's own words first. He never said those figures; his yes makes them his.
 *
 * A step nobody watched (a goal step, the autopilot, a file read in the background) is not his instruction: what such a step may
 * change is named where it runs (routers.ts runUnattended onlyRuns), and everything else it asks for is held as a step for his yes.
 */

/** What an action does, by its declaration: only his own records, or something that reaches outside the firm. */
export const EFFECTS = ["internal", "outside"] as const;
export type Effect = (typeof EFFECTS)[number];

/**
 * An action as the policy reads it, every part typed on its declaration. `valuesFrom` "file": what it writes is not his word but
 * what Claude read in one of his files (a round read from their counter), shown to him with the file's own words before it is
 * kept; absent, the values are his word.
 */
export type GatedAction = { effect: Effect; valuesFrom?: "file" };

/**
 * Whether the action waits for his yes: one that reaches outside, or one whose values are a file's reading he has not seen yet.
 * An internal change on his word never waits. Pure.
 */
export function waitsForHisYes(a: GatedAction): boolean {
  return a.effect === "outside" || a.valuesFrom === "file";
}
