/**
 * THE QUESTION ABOUT WHICH BUILDING, ONE SENTENCE IN ONE PLACE (the desk, 10-10, from the test lane's read of the
 * like-addressed building; his to reverse).
 *
 * Every tool that writes on a building and is not sure which one asked "Is it this building? I have not changed
 * anything; call again with propertyId: 1." That offers the number ahead of his answer: a guess with a question
 * mark on it. Now the buildings are listed by what they are, nothing was written, and one note to Claude says
 * his answer decides and how it is carried. No number is offered ahead of it.
 */
import { forClaude } from "../../whichOne";

type Listed = { id: number; address: string; city?: string | null };

/** What Claude is told under the question when the building must be one on file. */
export const WHICH_BUILDING_NOTE = "ask him and wait; his answer decides, never you. When he says which building it is, call again with that building's number as propertyId.";

/** What a tool that may put a building on file tells Claude under its question: his answer decides, and how each answer is carried. */
export const NEW_BUILDING_NOTE = "ask him and wait; his answer decides, never you. If he says it is a building listed here, call again with that building's number as propertyId. If he says it is a DIFFERENT building, call again with newBuilding: true, and city when he says the town.";

/** The question, the buildings it could be, and the note. `orDifferent` when the tool may put a new building on file; `note` a tool's own way of carrying his answer. */
export function buildingQuestion(listed: Listed[], orDifferent = false, note?: string): string {
  const one = listed.length === 1;
  const asks = orDifferent
    ? (one ? "Is it this building, or a different one?" : "Which building is it, or is it a different one?")
    : (one ? "Is it this building?" : "Which building is it?");
  return [`${asks} Nothing was written.`, ...listed.map((x) => `- #${x.id} ${x.address}${x.city ? `, ${x.city}` : ""}`)].join("\n")
    + `\n\n${forClaude(note ?? (orDifferent ? NEW_BUILDING_NOTE : WHICH_BUILDING_NOTE))}`;
}
