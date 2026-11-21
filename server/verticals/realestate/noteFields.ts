/**
 * A REPORT'S NOTES AND PARAGRAPHS KEPT AS FIELDS OF HIS LISTINGS, TAKEN OFF THEM (the owner's yes, 10-21, M7: "Keep facts only";
 * #437 kept "Contact may represent other properties in this report..." as leasingCompanyNote on all 29 suites, and each
 * building's overview paragraph as propertyOverview on each of its suites). The read keeps neither now (reportSpaces.ts).
 *
 * For an upload, on its live listings: a text field of his that holds the very same words on every one of them (two or more) is a
 * note of the report's; and a field the caller names (the desk names a paragraph field: no field's name is matched by code). Each
 * such value is taken off through the store's clear: its row kept, marked not current, on the record of changes (rule 5). The
 * words stay in the file's text.
 * notesPlan reads and decides, writing nothing; applyNotes writes the plan it is given. Run by scripts/retire-note-fields.ts.
 */
import { and, eq, isNull } from "drizzle-orm";
import { inList } from "../../inList";
import { entityAttributeDefs, entityAttributeValues, listingHistory, listings } from "../../../drizzle/schema";
import { getDb } from "../../db";

export type NotesPlan = { uploadId: number; listings: number; fields: Array<{ key: string; why: "the same on every listing" | "named"; values: number; sample: string }>; offs: Array<{ listingId: number; key: string }> };

/** The plan for an upload's listings. Read only. */
export async function notesPlan(businessId: number, uploadId: number, named: readonly string[] = []): Promise<NotesPlan> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const ids = (await db.selectDistinct({ id: listingHistory.listingId }).from(listingHistory).innerJoin(listings, eq(listings.id, listingHistory.listingId))
    .where(and(eq(listingHistory.businessId, businessId), eq(listingHistory.documentId, uploadId), isNull(listingHistory.removedAt), isNull(listings.removedAt))))
    .map((r) => r.id).filter((x): x is number => x != null);
  const plan: NotesPlan = { uploadId, listings: ids.length, fields: [], offs: [] };
  if (!ids.length) return plan;
  const vals = await db.select({ listingId: entityAttributeValues.recordId, key: entityAttributeDefs.key, text: entityAttributeValues.valueText })
    .from(entityAttributeValues).innerJoin(entityAttributeDefs, eq(entityAttributeDefs.id, entityAttributeValues.defId))
    .where(and(eq(entityAttributeValues.businessId, businessId), eq(entityAttributeValues.current, true), eq(entityAttributeDefs.entity, "market_listing"),
      eq(entityAttributeDefs.type, "text"), inList(entityAttributeValues.recordId, ids)));
  const byKey = new Map<string, Array<{ listingId: number; text: string }>>();
  for (const v of vals) if (v.text != null) byKey.set(v.key, [...(byKey.get(v.key) ?? []), { listingId: v.listingId, text: v.text }]);
  for (const [key, vs] of Array.from(byKey)) {
    const everyOne = ids.length >= 2 && vs.length === ids.length && vs.every((v) => v.text === vs[0].text);
    // parse-only: membership in the caller's typed list of field keys
    const isNamed = named.includes(key);
    if (!everyOne && !isNamed) continue;
    plan.fields.push({ key, why: everyOne ? "the same on every listing" : "named", values: vs.length, sample: vs[0].text.slice(0, 100) });
    for (const v of vs) plan.offs.push({ listingId: v.listingId, key });
  }
  return plan;
}

/** The plan, as lines. Pure. */
export function notesPlanLines(p: NotesPlan): string[] {
  return [
    `upload #${p.uploadId}: ${p.listings} live listings; ${p.fields.length} fields to take off them (${p.offs.length} values):`,
    ...p.fields.map((f) => `  ${f.key} (${f.why}), ${f.values} values, e.g. "${f.sample}${f.sample.length >= 100 ? "..." : ""}"`),
  ];
}

/** The plan, written in one transaction, each listing's values taken off on its line of the record of changes. Throws a refusal. */
export async function applyNotes(businessId: number, p: NotesPlan): Promise<number> {
  if (!p.offs.length) return 0;
  const { MARKET_LISTING_STORE } = await import("./entities");
  const { RefusedWrite } = await import("../../entities/store");
  const { inOneTransaction } = await import("../../tenant");
  const byListing = new Map<number, string[]>();
  for (const o of p.offs) byListing.set(o.listingId, [...(byListing.get(o.listingId) ?? []), o.key]);
  return inOneTransaction(businessId, async () => {
    for (const [id, keys] of Array.from(byListing)) {
      const w = await MARKET_LISTING_STORE.update(businessId, id, {}, { domain: true, op: "note_field", said: `a note of upload #${p.uploadId}, not a fact of the listing`, clear: keys });
      if (!w.ok) throw new RefusedWrite(`listing #${id}'s ${keys.join(", ")} not taken off: ${w.refused}`);
    }
    return p.offs.length;
  });
}
