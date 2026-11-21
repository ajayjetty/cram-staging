/**
 * WHAT A BROKERAGE PUTS IN FRONT OF CLAUDE EACH MESSAGE, AS DATA, READ FRESH FROM THE RECORDS (the module's focus hook).
 *
 * Item 2.8 (one resolver + context, MASTER 11-03) deleted every carry this file held between messages: the deal of the last
 * turn (lastList.ts workedOn "before"), the conversation's stored client (activeClient.ts), the deal open on the right weighed
 * against them, and the facts of "the deal of this session". Which record he means is Claude's to read from the conversation and
 * the last list shown (server/resolver.ts, resolve_entity by #id). What stays is data read from the records each message, the same
 * for every message, with no sentence of ours: his client searches by #id, the space-use words his listings write with how many
 * spaces state each, the buildings he manages and their tenants by #id, and the deal of the Next button he pressed with this
 * message (a typed fact of this message).
 */
import { turnBegins } from "./lastList";
import type { OpenThing } from "../../../shared/openThing";
import { listSearches } from "./scoreWork";
import { nameOfSearch } from "./clientSearch";
import { managedFocus } from "./tenantLookup";
import { getDeal } from "./deals";
import { partsNotRead } from "../../notRead";

export async function realEstateFocus(businessId: number, _open?: OpenThing | null, pressed?: { type: string; id: number } | null): Promise<unknown[]> {
  // A NEW MESSAGE BEGINS HERE, before any tool runs: what the last one worked on is cleared (lastList.ts turnBegins; item 2.8).
  turnBegins(businessId);
  // A PART THAT CANNOT BE READ IS SAID AS NOT READ (G8, 10-17), never left out as if there were none.
  const pr = partsNotRead("focus", businessId);
  const searchesRead = pr.part("his client searches", listSearches(businessId), []);
  const usesRead = searchesRead.then((searches) => searches.length ? pr.part("the space use values in his listings", useWordsOf(businessId), null) : null);
  const pressedRead = pressed?.type === "deal" ? pr.part("the deal of the Next button he pressed", getDeal(businessId, pressed.id), null) : Promise.resolve(null);
  const managedRead = pr.part("the buildings he manages and their tenants", managedFocus(businessId), null);
  const [searches, uses, managed, pressedDeal] = await Promise.all([searchesRead, usesRead, managedRead, pressedRead]);
  return [
    ...(searches.length ? [{ clientSearches: searches.map((x) => ({ searchId: x.id, name: nameOfSearch(x) })) }] : []),
    ...(uses ? [uses] : []),
    ...(managed ? [managed] : []),
    ...(pressedDeal ? [{ pressedNextFor: { dealId: pressedDeal.id, title: pressedDeal.title } }] : []),
    ...(pr.parts.length ? [{ notRead: [...pr.parts] }] : []),
  ];
}

/**
 * THE USE WORDS HIS LISTINGS WRITE, AS WRITTEN, WITH HOW MANY SPACES STATE EACH (the test lane, 10-07: whether "Warehouse" fits an
 * industrial client is Claude's to judge, so it is shown every value as written before it ranks). Null when he has no listings.
 */
export async function useWordsOf(businessId: number): Promise<{ spaceUseWords: Array<{ word: string; spaces: number }>; spacesStatingNone: number } | null> {
  // Each space-use word with how many of his listings state it, counted in the database (fix 4: no listing is read to count it).
  const rows = await (await import("./marketStore")).spaceUseCounts(businessId);
  const stated = rows.filter((r) => (r.use ?? "").trim()).sort((x, y) => y.n - x.n || String(x.use).localeCompare(String(y.use)));
  if (!stated.length) return null;
  return { spaceUseWords: stated.map((r) => ({ word: String(r.use).trim(), spaces: r.n })), spacesStatingNone: rows.filter((r) => !(r.use ?? "").trim()).reduce((k, r) => k + r.n, 0) };
}
