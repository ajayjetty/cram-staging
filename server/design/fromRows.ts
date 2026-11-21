/**
 * THE SECTION ROWS, READ FOR A DRAW (2.12 slice 2b). One owner's sections in place order, each with its items and refs in place order;
 * removed rows are left out (rule 5: never deleted, only marked). A ref is turned into an item by the caller's lookup (a photo's address,
 * a review's quote, a listing's card); a ref the lookup cannot find is named in notOnFile, never a stale id (rule 3).
 */
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { pageSectionItems, pageSectionRefs, pageSections } from "../../drizzle/schema";
import { getDb } from "../db";
import { LIBRARY_KINDS, type SECTION_OWNERS, type SECTION_REF_KINDS } from "../entities/horizontal/pageSection";
import type { DrawSection, LibraryKind, SectionItem } from "./sections";

export type SectionRef = { kind: (typeof SECTION_REF_KINDS)[number]; recordId: number; field: string | null };
export type RefLookup = (ref: SectionRef) => Promise<SectionItem | null>;

// parse-only: a stored kind column checked against the typed vocabulary; no words read
const isKind = (k: string): k is LibraryKind => (LIBRARY_KINDS as readonly string[]).includes(k);

export async function sectionsFromRows(
  businessId: number, ownerKind: (typeof SECTION_OWNERS)[number], ownerId: number, lookup: RefLookup,
): Promise<{ sections: DrawSection[]; notOnFile: string[] }> {
  const db = await getDb();
  if (!db) throw new Error("database not available");
  const secs = await db.select().from(pageSections)
    .where(and(eq(pageSections.businessId, businessId), eq(pageSections.ownerKind, ownerKind), eq(pageSections.ownerId, ownerId), isNull(pageSections.removedAt)))
    .orderBy(asc(pageSections.position), asc(pageSections.id));
  const notOnFile: string[] = [];
  if (!secs.length) return { sections: [], notOnFile };
  const ids = secs.map((s) => s.id);
  const items = await db.select().from(pageSectionItems)
    .where(and(eq(pageSectionItems.businessId, businessId), inArray(pageSectionItems.sectionId, ids), isNull(pageSectionItems.removedAt)))
    .orderBy(asc(pageSectionItems.position), asc(pageSectionItems.id));
  const refs = await db.select().from(pageSectionRefs)
    .where(and(eq(pageSectionRefs.businessId, businessId), inArray(pageSectionRefs.sectionId, ids), isNull(pageSectionRefs.removedAt)))
    .orderBy(asc(pageSectionRefs.position), asc(pageSectionRefs.id));
  const sections: DrawSection[] = [];
  for (const s of secs) {
    if (!isKind(s.kind)) { notOnFile.push(`section #${s.id}`); continue; }
    const own: SectionItem[] = items.filter((i) => i.sectionId === s.id).map((i) => ({
      title: i.title, detail: i.detail, label: i.label, value: i.value, was: i.was, q: i.q, a: i.a, quote: i.quote,
      attribution: i.attribution, rating: i.rating, price: i.price, cadence: i.cadence, when: i.when, url: i.url, caption: i.caption, cells: i.cells,
    }));
    for (const r of refs.filter((x) => x.sectionId === s.id)) {
      const it = await lookup({ kind: r.kind as SectionRef["kind"], recordId: r.recordId, field: r.field });
      if (it) own.push(it); else notOnFile.push(`${r.kind} #${r.recordId}`);
    }
    sections.push({ kind: s.kind, heading: s.heading, words: s.words, items: own });
  }
  return { sections, notOnFile };
}
