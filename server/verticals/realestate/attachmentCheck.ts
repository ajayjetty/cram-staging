/**
 * AN ATTACHMENT IS THIS DEAL'S BEFORE IT GOES (Improvement 92).
 *
 * In his own history a letter for a different restaurant group went to this tenant's broker. A held
 * email carrying a deal's document is read again at the moment of his yes: the document's own
 * words are checked against the people and the address on its deal and on his other open deals.
 * A document that names someone or an address that belongs only to ANOTHER deal is not sent, and
 * he is told which deal it names. Nothing reads his sentence; this reads our own document.
 */

import { and, eq } from "drizzle-orm";
import { deliverables } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { flattenSections } from "../../recall";
import { getDeal, getProperty, listDeals, partiesByDeal } from "./deals";
import { dealOpen } from "./entities/deal";

/** Documents whose subject is several deals at once. */
const MANY_DEALS = new Set(["listing_report"]);

export type DealMarks = { title: string; names: string[]; addresses: string[] };

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `; // exact-value: wrongDealIn's own key, a safety guard against sending another deal's document
/** A name or address worth matching: two words or more, or one long word. Pure. */
const usable = (s: string | null | undefined): s is string => {
  const t = (s ?? "").trim();
  return t.length >= 6 || t.split(/\s+/).length >= 2;
};
const inText = (text: string, mark: string) => text.includes(norm(mark)); // exact-value: wrongDealIn: another deal's name or address in the document holds the send

/**
 * Why this document must not go with this deal's email, or null. A mark (a person or an address)
 * that is also this deal's is never held against it. Pure.
 */
export function wrongDealIn(text: string, own: DealMarks, others: DealMarks[]): string | null {
  const t = norm(text);
  const ours = new Set([...own.names, ...own.addresses].filter(usable).map((m) => norm(m)));
  for (const o of others) {
    const theirs = [...o.names, ...o.addresses].filter(usable).filter((m) => !ours.has(norm(m)));
    const hit = theirs.find((m) => inText(t, m));
    if (hit) return `it names ${hit.trim()}, which belongs to ${o.title}, not ${own.title}`;
  }
  return null;
}

/**
 * Each deal's people and address, read from the records. A READ THAT FAILS IS THROWN (the desk, 10-10): softened,
 * the other deals came back with nobody and no address on them, so nothing in the document could look like
 * theirs, and the check passed a letter it could not check. The caller sends nothing on a throw.
 */
async function marksOf(businessId: number, deals: Array<{ id: number; title: string; propertyId?: number | null }>): Promise<Map<number, DealMarks>> {
  const parties = await partiesByDeal(businessId, deals.map((d) => d.id));
  const out = new Map<number, DealMarks>();
  for (const d of deals) {
    const prop = d.propertyId ? ((await getProperty(businessId, d.propertyId)) as { address?: string | null } | null) : null;
    const names = ((parties.get(d.id) ?? []) as Array<{ name: string | null }>).map((p) => p.name ?? "").filter(Boolean);
    out.set(d.id, { title: d.title, names, addresses: prop?.address ? [prop.address] : [] });
  }
  return out;
}

/**
 * At the yes: the document is read and checked against its deal. Returns why it must not go, or
 * null. A check that cannot be made stops it (a wrong letter out is worse than a second yes).
 */
export async function attachmentNotThisDeal(businessId: number, ref: { dealId: number; documentId: number }): Promise<string | null> {
  const db = await getDb();
  if (!db) return "I could not check the attachment just now, so it was not sent. Say send it again in a moment";
  const [doc] = await db.select({ title: deliverables.title, kind: deliverables.kind, sections: deliverables.sections }).from(deliverables)
    .where(and(eq(deliverables.businessId, businessId), eq(deliverables.id, ref.documentId))).limit(1);
  const deal = await getDeal(businessId, ref.dealId);
  if (!doc || !deal) return "the document or its deal is no longer on file, so it was not sent";
  // A listing's activity report names every company on the listing by design: their deals are its subject.
  if (MANY_DEALS.has(String(doc.kind))) return null;
  // His other open deals, not softened: read as none, there was no other deal for the document to belong to.
  const open = (await listDeals(businessId)).filter((d) => d.id !== deal.id && dealOpen(d)) as Array<{ id: number; title: string; stage: string; propertyId?: number | null }>;
  const marks = await marksOf(businessId, [deal as never, ...open]);
  const why = wrongDealIn(`${doc.title}\n${flattenSections(doc.sections)}`, marks.get(deal.id)!, open.map((d) => marks.get(d.id)!).filter(Boolean));
  return why ? `the attached ${doc.title} looks like another deal's: ${why}. It was not sent; check the document, then say send it again` : null;
}
