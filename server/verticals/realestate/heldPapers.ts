/**
 * A HELD LETTER RE-CHECKS ITS TERMS (the owner, 10-24: "LOIs: deal terms changed since the fill"). A held step that sends a document of
 * his is stale when that document is a filled paper whose round of terms (deliverablePapers.termsRoundId,
 * what it was filled from) has a newer round on the same deal, or was itself changed, after the paper was made. Read in SQL by typed ids;
 * the trade's hook heldStepStands (heldSteps.ts withdrawIfStale). Null when it stands; else why not, with how to redo it.
 * The documents a held step sends, by typed ids: a held email_document or email_letter step names its documentId (the one path, a held
 * send; DECISIONS 1x, 1cb); the one older emailed draft kept on file carries its document as a link (draftLinks.documentId), read as stored.
 */
import { and, eq, gt, inArray } from "drizzle-orm";
import { dealTerms, deals, deliverables, recordChanges } from "../../../drizzle/schema";
import { getDb } from "../../db";

const idOf = (v: unknown) => { const n = Number(String(v ?? "").replace(/^#/, "")); return Number.isInteger(n) && n > 0 ? n : null; }; // parse-only: our own #id form

export async function paperStepStands(businessId: number, step: { tool: string; args: Record<string, unknown> }): Promise<string | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const ids = [idOf(step.args.documentId)];
  const draftId = step.tool === "act" ? idOf(step.args.draft_id) : null;
  if (draftId != null) ids.push(...(await (await import("../../drafts")).draftLinksBy(businessId, { draftId: [draftId] })).map((r) => r.documentId));
  for (const docId of Array.from(new Set(ids.filter((n): n is number => n != null)))) {
    const why = await paperStands(businessId, docId);
    if (why) return why;
  }
  return null;
}

/** One document: null when it is no filled paper, or its terms stand; else why not. */
async function paperStands(businessId: number, docId: number): Promise<string | null> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  // The filled paper through its own store (2.10 B, documents), then its document.
  const { DOCUMENT_PAPER } = await import("./entities/documentParts");
  const [paper] = await (await import("../../entities/store")).rowsOf<{ termsRoundId: number | null; createdAt: Date }>(DOCUMENT_PAPER, businessId, { deliverableId: [docId] });
  const [doc] = paper ? await db.select({ title: deliverables.title, kind: deliverables.kind, deal: deliverables.dealId }).from(deliverables).where(eq(deliverables.id, docId)).limit(1) : [];
  const p = paper && doc ? { round: paper.termsRoundId, made: paper.createdAt, ...doc } : undefined;
  if (!p?.round) return null;
  const [r] = await db.select({ dealId: dealTerms.dealId, version: dealTerms.version }).from(dealTerms).where(and(eq(dealTerms.businessId, businessId), eq(dealTerms.id, p.round))).limit(1);
  if (!r) return null;
  const [d] = await db.select({ title: deals.title }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.id, r.dealId))).limit(1);
  const what = p.title || "this letter";
  const newer = await db.select({ id: dealTerms.id, version: dealTerms.version }).from(dealTerms)
    .where(and(eq(dealTerms.businessId, businessId), eq(dealTerms.dealId, r.dealId), gt(dealTerms.version, r.version), gt(dealTerms.createdAt, p.made)));
  if (newer.length) return `Not sent: the terms on ${d?.title ?? "the deal"} changed since "${what}" was filled (round ${Math.max(...newer.map((x) => x.version))} is newer than the round ${r.version} it states). Say draft it again to redo it with the new terms.`;
  const changed = await db.select({ id: recordChanges.id }).from(recordChanges)
    .where(and(eq(recordChanges.businessId, businessId), inArray(recordChanges.kind, ["terms_round_facts", "terms_round_change"]), eq(recordChanges.recordId, p.round), gt(recordChanges.createdAt, p.made), eq(recordChanges.status, "applied"))).limit(1);
  return changed.length ? `Not sent: round ${r.version} of the terms on ${d?.title ?? "the deal"} was changed since "${what}" was filled. Say draft it again to redo it with the terms as they are now.` : null;
}
