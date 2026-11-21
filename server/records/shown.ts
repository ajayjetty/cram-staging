/**
 * MANY RECORDS WHOLE FOR A SCREEN, IN ONE READ (rule 1 display, rule 10 web and phone alike): each record of one contract by its
 * #id, read through its store with the fields he added, its links by name (displayLinks.ts linksOf, one read per linked kind),
 * as the display says it (display.ts displayOf): every fact the contract shows, figures first, then what it does not state.
 * The list screens send it beside each row (`shown`), as deals.get sends a building's (displayLinks.ts shownOf); a screen
 * lists the lines as sent and picks none. A record not on file for this business has none. A refused read throws.
 */
import { inList } from "../inList";
import type { EntityContract } from "../entities/defineEntity";
import { displayOf, type Shown } from "../entities/display";
import { linksOf } from "../entities/displayLinks";
import { RefusedWrite, storeOf } from "../entities/store";

export async function shownMany(businessId: number, c: EntityContract, ids: Array<number | null | undefined>, tz?: string): Promise<Map<number, Shown>> {
  const want = Array.from(new Set(ids.filter((x): x is number => typeof x === "number")));
  const out = new Map<number, Shown>();
  if (!want.length) return out;
  const found = await storeOf(c).find(businessId, {}, { where: [inList(c.idColumn, want)] });
  if (!Array.isArray(found)) throw new RefusedWrite(found.refused);
  for (const p of await linksOf(businessId, c, found)) out.set(p.id, displayOf(c, p, tz));
  return out;
}
