/**
 * The clients, in front of the model, every turn.
 *
 * The record block used to carry ONE search, whichever was newest in focus. Say "for
 * him" about a client who is not that one and, from the model's side, he had no details
 * on file: nothing to answer from, no reason to call the reader, so it asked for the
 * size and budget it had been shown two turns earlier. "Back to Ravi" only worked when
 * the thread still happened to contain the card.
 *
 * So the open searches go in (the twelve touched most recently; a line says how many more
 * are open and how they are found), name first and need second. NONE IS MARKED AS THE ONE IN HAND (the desk's
 * decision, 10-10, his to reverse): the mark went on whichever search was touched last anywhere on the account,
 * so a ranking for one client made that client "in hand" in another client's conversation. Then
 * "him", "back to Ravi" and "no, we need to search a property for him" all resolve
 * without a lookup, two clients with the same need are still told apart by name, and the
 * model never asks for what is already here. About forty tokens a client.
 *
 * Knowing is the prompt's job; doing and showing stay the reader's, the last line says
 * so, in the block itself, because an instruction that lives beside the facts is read
 * and one that lives in the system prompt competes with every other paragraph there.
 */
import { listSearches } from "./scoreWork";
import { nameOfSearch } from "./clientSearch";


export async function realEstateRecordLines(businessId: number): Promise<string[]> {
  // The market reports still being read into his listings (the realtor's seven reports, 10-05: his
  // answers rested on listings half read, and nothing told Claude so). Facts from the job rows.
  // A part that could not be read is written in as that, never as no clients or no reads under way.
  const [searches, reads] = await Promise.all([
    listSearches(businessId).catch((e: unknown) => {
      console.error(`[record lines] biz=${businessId}: his clients could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return null;
    }),
    import("./marketReportReader").then((m) => m.readsInProgressLine(businessId)).catch((e: unknown) => {
      console.error(`[record lines] biz=${businessId}: the reports being read could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
      return undefined;
    }),
  ]);
  const readLines = reads === undefined ? ["Market reports being read into his listings: could not be read this turn."] : reads ? [reads] : [];
  if (searches === null) return [...readLines, "His clients and their requirements: could not be read this turn. Never say he has none."];
  if (!searches.length) return readLines;
  // listSearches is newest-touched first, and the newest-touched search is the one in
  // hand, the same rule dealWork.ts uses to pick a focus.
  // Every open client is carried here, by name and #id (no count of them is cut; Bug 267: none is taken for gone).
  // IDS AND NAMES ONLY (BUILD-1031 rule 7, the owner 10-30): each open client by name and #id; what they need is read in the turn
  // (query_records kind client_search view needs), never carried here.
  const lines = searches.map((s) => `- ${nameOfSearch(s)}${(s as { id?: number }).id ? ` (#${(s as { id?: number }).id})` : ""}`);
  return [
    ...readLines,
    "YOUR CLIENTS (open searches, by name and #id):",
    ...lines,
    // Scoped to what the CLIENT needs. Unscoped, it pulled deal talk in: once this block
    // actually reached the model, "the landlord on University Ave is asking 7.25" (a
    // counter on the client's deal) and "read it back" (after a round) went here too.
    "When the owner asks what a client needs, or names one of them, read that client's record (query_records kind client_search view needs, its #id). When the owner changes what a client needs, size, budget, town, a must-have, it goes through save_search with searchIds [that #id], and a new client's brief through save_search with searchIds empty: never say it is noted or saved yourself, because nothing is saved unless that tool ran this turn. A figure from a landlord, seller or the other side is a round of terms on a deal, not a client's need. Never ask for a detail that is already here.",
  ];
}
