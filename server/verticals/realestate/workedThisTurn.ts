/**
 * THE RECORDS A TURN WORKED ON, FOR ITS NEXT STEPS (the owner, 10-10: what is offered next is about the last turn;
 * the realtor's own chat, 10-09: under replies about a NEW buyer, who had no deal yet, the Next buttons offered
 * another purchase's title report and another client's ranking).
 *
 * Asked once as a turn ends. What the trade itself marked while the turn's tools ran (lastList.ts: a deal a call
 * was given by its id, wrote on or was let through on), and the records that are part of each such deal: the
 * people on it and its building. Each as "type:id" (the conversation's stored client is deleted by item 2.8). Empty when the turn worked on no record: a question about the whole book narrows nothing.
 * Reads ids from rows; no word of his, and none of a tool's answer. A read that fails THROWS (G8), never "worked on none".
 */
import { getDeal, partiesWithNames } from "./deals";
import { dealsThisTurn } from "./lastList";

export async function workedThisTurn(businessId: number): Promise<string[]> {
  const out = new Set<string>();
  for (const id of dealsThisTurn(businessId)) {
    out.add(`deal:${id}`);
    const [deal, people] = await Promise.all([getDeal(businessId, id), partiesWithNames(businessId, id)]);
    if (deal?.propertyId) out.add(`property:${deal.propertyId}`);
    for (const p of people) if (p.contactId != null) out.add(`contact:${p.contactId}`);
  }
  return Array.from(out);
}
