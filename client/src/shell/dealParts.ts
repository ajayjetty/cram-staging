/**
 * A PART OF A DEAL OR OF THE CLIENTS LIST THAT COULD NOT BE READ SAYS SO IN ITS OWN PLACE (the desk, 10-10; his
 * rule of 10-08). The server reads each part on its own and names the ones whose read failed (`notRead` on a row
 * of deals.list, on deals.get, on deals.clientsParts; deals.clients itself keeps the plain list a phone reads). One part unreadable keeps everything that was read: the list
 * and the deal stay on the screen, and the part reads "could not be read just now", never as none. Pure.
 */

/** What each part of a deal says in its place when it could not be read. */
export const DEAL_PART_SAID: Record<string, string> = {
  terms: "The terms could not be read just now",
  building: "The building could not be read just now",
  people: "The people on it could not be read just now",
  documents: "Part of the documents could not be read just now",
  holder: "Who has it could not be read just now",
  bothSides: "Whether you are on both sides of this building could not be read just now",
  intake: "What is in from the owner could not be read just now",
  between: "What moved between the people on it could not be read just now",
};

/** The parts a row of the Deals list draws, in the order it draws them. */
const ON_A_ROW = ["terms", "building", "holder"];

/** What a row of the Deals list says beside the deal for the parts of it that could not be read. */
export function rowNotRead(notRead: readonly string[] | undefined): string[] {
  return ON_A_ROW.filter((p) => (notRead ?? []).includes(p)).map((p) => DEAL_PART_SAID[p]); // parse-only: a list of our own part codes
}

/** A row for a deal's panel, in the place the part would be. Empty when the part was read. */
export function partRow(notRead: readonly string[] | undefined, part: string): Array<{ name: string; meta: string }> {
  return (notRead ?? []).includes(part) && DEAL_PART_SAID[part] ? [{ name: DEAL_PART_SAID[part], meta: "Try again in a moment." }] : []; // parse-only: a list of our own part codes
}

/**
 * WHETHER THE PANEL OFFERS TO DRAFT THE DEAL'S PAPER (the owner's own test on live, 10-10: with no purchase offer
 * form on file the panel still showed "Draft the purchase offer with these terms?" with a button, under a reply
 * that said he has no such form; nothing is offered that the app cannot do). The server says whether a form of the
 * kind the deal needs is on file (router.ts `paperForm`): on file, the draft is offered; not on file, it is not, and
 * a row in that place says so and that he can upload his; unreadable, it is not offered and the row says that.
 * An answer with no word on it (an older server) offers as before. Pure.
 */
export function draftOffer(
  paperForm: { onFile: boolean | null } | null | undefined, paperName: string,
): { offer: true } | { offer: false; row: { name: string; meta: string } } {
  if (!paperForm || paperForm.onFile === true) return { offer: true };
  return paperForm.onFile === false
    ? { offer: false, row: { name: `No ${paperName} form is on file yet`, meta: "Upload yours and the draft is offered here." } }
    : { offer: false, row: { name: `Whether a ${paperName} form is on file could not be read just now`, meta: "So the draft is not offered. Try again in a moment." } };
}

/** What the Clients list says, above its rows, for each part it could not read. */
export const CLIENT_PART_SAID: Record<string, string> = {
  searches: "Clients with a search on file could not be read just now, so only clients on an open deal are listed.",
  deals: "Open deals could not be read just now, so a client with only a deal is not listed and no client shows theirs.",
  made: "Surveys and client pages could not be read just now.",
  tours: "Tours could not be read just now.",
  ranking: "Rankings could not be read just now.",
  holder: "Who has each client could not be read just now.",
};

/** The lines for the parts that could not be read, in one order whatever order the reads failed in. */
export function clientsNotRead(notRead: readonly string[] | undefined): string[] {
  return Object.keys(CLIENT_PART_SAID).filter((p) => (notRead ?? []).includes(p)).map((p) => CLIENT_PART_SAID[p]); // parse-only: a list of our own part codes
}

/**
 * A client's stage is the furthest piece made for them (deal, client page, tour, survey, ranking). It is sure
 * only when every piece that would put them further was read: with the deals unreadable, "ranked" may be a client
 * with an open deal. Unsure, the row says the stage could not be read and never a stage that may be behind.
 */
const FURTHER: Record<string, string[]> = {
  "deal open": [],
  "client page made": ["deals"],
  "tour planned": ["deals", "made"],
  "survey made": ["deals", "made", "tours"],
  ranked: ["deals", "made", "tours"],
  "needs only": ["deals", "made", "tours", "ranking"],
};
export function stageSure(stage: string, notRead: readonly string[] | undefined): boolean {
  return !(FURTHER[stage] ?? Object.keys(CLIENT_PART_SAID)).some((p) => (notRead ?? []).includes(p)); // parse-only: a list of our own part codes
}
export const STAGE_NOT_READ = "stage not read";

/** A deal's own stage list, as the server sends it (deals.get `track`). */
export type Track = {
  label: string;
  steps: Array<{ key: string; label: string; state: "done" | "now" | "next" | "later"; moves: string[] }>;
  current: { key: string; label: string } | null;
  next: { key: string; label: string } | null;
};

/** One row per stage, in order: the current one marked, the next one named, each stage's moves on hover. */
export function trackRows(track: Track | null | undefined): Array<{ name: string; meta?: string; right?: string; hint?: string }> {
  if (!track) return [];
  const RIGHT: Record<string, string | undefined> = { now: "now", next: "next", done: "done" };
  return track.steps.map((st, i) => ({
    name: `${i + 1}. ${st.label}`,
    // The latest reason shows; every move on this stage shows on hover. A stage past the current one carries only
    // the server's "marked Oct 9, then moved back" line, never its old move (dealStages.ts trackView).
    meta: st.moves.length ? st.moves[st.moves.length - 1] : undefined,
    right: RIGHT[st.state],
    hint: st.moves.length ? st.moves.join("\n") : undefined,
  }));
}
