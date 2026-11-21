/**
 * THE NAMES OF THE RECORDS A RECORD LINKS TO, READ FOR ITS DISPLAY (display.ts Linked; the owner's order, 10-20, rule 1: a
 * link to another record is shown by that record's name, never hidden and never as a #id). For a list of one contract's
 * records: every reference fact's linked records, read through the linked contract's own store (scoped to the business,
 * records taken off left out), one read per linked kind; each record's links by fact. A linked kind with no store is not
 * looked up (said by its kind). A refused read throws.
 */
import { inList } from "../inList";
import type { EntityContract, Projection } from "./defineEntity";
import { displayOf, type Linked, type Shown } from "./display";
import { contractNamed, contractsOnTableOf, RefusedWrite, storeOf } from "./store";

export async function linksOf<P extends Pick<Projection, "facts">>(businessId: number, c: EntityContract, rows: P[]): Promise<Array<P & Linked>> {
  const refs = Object.entries(c.facts).flatMap(([k, f]) => (f.kind === "ref" ? [{ fact: k, to: f.to }] : []));
  if (!refs.length || !rows.length) return rows;
  const wanted = new Map<string, Set<number>>();
  for (const r of refs) for (const row of rows) {
    const v = row.facts[r.fact];
    if (typeof v === "number") wanted.set(r.to, (wanted.get(r.to) ?? new Set<number>()).add(v));
  }
  const names = new Map<string, Map<number, string>>();
  for (const [to, ids] of Array.from(wanted)) {
    const linked = contractNamed(to);
    if (!linked) continue;
    const found = await storeOf(linked).find(businessId, {}, { where: [inList(linked.idColumn, Array.from(ids))] });
    if (!Array.isArray(found)) throw new RefusedWrite(found.refused);
    const named = new Map(found.map((p) => [p.id, p.label] as const));
    // AN ID NOT IN THE LINKED CONTRACT'S OWN ROWS IS LOOKED FOR IN THE OTHER CONTRACTS OF ITS TABLE (#117: a deal link to a listing
    // deal is a row of the same deals table, the listing contract's), so a record on file is never said as not on file.
    for (const sibling of contractsOnTableOf(linked)) {
      const missing = Array.from(ids).filter((id) => !named.has(id));
      if (!missing.length) break;
      const more = await storeOf(sibling).find(businessId, {}, { where: [inList(sibling.idColumn, missing)] });
      if (!Array.isArray(more)) throw new RefusedWrite(more.refused);
      for (const p of more) named.set(p.id, p.label);
    }
    names.set(to, named);
  }
  return rows.map((row) => {
    const links: Record<string, string | null> = {};
    for (const r of refs) {
      const v = row.facts[r.fact];
      const read = names.get(r.to);
      if (typeof v !== "number" || !read) continue;
      // A linked record on file with no name is said by its kind (no entry); one not on file is null.
      if (read.has(v)) { if (read.get(v)) links[r.fact] = read.get(v)!; } else links[r.fact] = null;
    }
    return { ...row, links };
  });
}

/**
 * ONE RECORD WHOLE FOR A SCREEN (web and phone alike, rule 10), read through its contract's store with the fields he added on
 * it: every fact the contract shows, by its label, figures first, its links by name, then what it does not state (display.ts
 * displayOf). A screen lists these lines as sent; it picks none. Null: not on file for this business.
 */
export async function shownOf(businessId: number, c: EntityContract, id: number, tz?: string): Promise<Shown | null> {
  const p = await storeOf(c).get(businessId, id);
  if (!p) return null;
  const [linked] = await linksOf(businessId, c, [p]);
  return displayOf(c, linked, tz);
}
