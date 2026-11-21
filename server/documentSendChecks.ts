/**
 * THE CHECKS A DOCUMENT'S SEND TAKES AT HIS YES, ONCE, FOR EVERY PATH (plan 11-03, item 2.6, DECISIONS 1af): the held send of a document
 * (verticals/realestate/heldSend.ts sendHeldDraft, the one path) and the email drafts already on file that carry one (draftAct.ts
 * sendEmailDraft, kept for those, rule 18). Moved here from draftAct.ts, unchanged, so both paths run the same checks:
 *  - a document out of date sends nothing (the trade's carriedStale: loiWork.ts letterStale), said why;
 *  - with a blank still empty, to his own client's side only (the trade's ownSideOnly, L172) it goes as a copy stamped DRAFT; to anyone
 *    else it goes as his yes approved it, each blank printed as a line (the desk's ruling 11-02 (2));
 *  - each document goes as its PDF (the trade's documentAttachment); one that cannot be made sends nothing;
 *  - each is opened for whoever it goes to, before it goes, only when the letter itself goes (the trade's releaseOnSend).
 * Shared code: it names no trade. Each check is the trade module's own, by typed ids; nothing here reads his words.
 */

/** This business's trade module, for its own doors. */
async function tradeOf(businessId: number) {
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  return moduleById(await moduleForBusiness(businessId));
}

/** A document a send carries that is out of date, said why; null when none is. */
export async function staleOfCarried(businessId: number, documentIds: number[]): Promise<string | null> {
  const mod = await tradeOf(businessId);
  for (const id of documentIds) {
    const stale = mod?.carriedStale ? await mod.carriedStale(businessId, id) : null;
    if (stale) return stale;
  }
  return null;
}

/** The documents a send carries whose blanks are still empty, through the trade's own read (L104). */
export async function blanksOfDocuments(businessId: number, documentIds: number[]): Promise<Array<{ title: string; blanks: string[] }>> {
  if (!documentIds.length) return [];
  const mod = await tradeOf(businessId);
  if (!mod?.blanksLeftOnSend) return [];
  const out: Array<{ title: string; blanks: string[] }> = [];
  for (const id of documentIds) { const b = await mod.blanksLeftOnSend(businessId, id); if (b) out.push(b); }
  return out;
}

/** Every recipient is on his own client's side of each document it carries that has an empty blank (L172; the trade's read). */
export async function toOwnSideOnly(businessId: number, documentIds: number[], contactIds: Array<number | null | undefined>): Promise<boolean> {
  const ids = contactIds.filter((c): c is number => typeof c === "number");
  if (!ids.length || ids.length !== contactIds.length) return false;
  const mod = await tradeOf(businessId);
  if (!mod?.ownSideOnly || !mod.blanksLeftOnSend) return false;
  for (const id of documentIds) {
    if (!(await mod.blanksLeftOnSend(businessId, id))) continue;
    if (!(await mod.ownSideOnly(businessId, id, ids))) return false;
  }
  return true;
}

/** What a document's send goes as, at his yes: refused (why), or its PDFs, whether they go stamped DRAFT, and whether a blank is shown. */
export type CarriedOutcome =
  | { why: string; failed: string }
  | { attachments: Array<{ filename: string; content: Buffer }>; asDraft: boolean; blanksShown: boolean };

/**
 * THE DOCUMENTS A SEND CARRIES, CHECKED AND MADE INTO ITS ATTACHMENTS AT HIS YES (the one place both send paths take them): out of date,
 * nothing goes; the DRAFT stamp to his own side with blanks; each opened for whoever it goes to when the letter itself goes; each as its
 * PDF. `why` is what he reads when nothing goes, `failed` the line kept on the send's own record when nothing goes. Throws when a read cannot be made: nothing goes.
 */
export async function carriedAtYes(businessId: number, documentIds: number[], contactIds: Array<number | null | undefined>, approvedBy: number): Promise<CarriedOutcome> {
  const attachments: Array<{ filename: string; content: Buffer }> = [];
  if (!documentIds.length) return { attachments, asDraft: false, blanksShown: false };
  const mod = await tradeOf(businessId);
  for (const id of documentIds) {
    const stale = mod?.carriedStale ? await mod.carriedStale(businessId, id) : null;
    if (stale) return { why: stale, failed: `document #${id} is out of date` };
  }
  // OWN CLIENT FIRST, THEN THE BLANKS (the owner's order 10-29): to his own client only, a draft goes with its blanks, stamped DRAFT; to anyone
  // else as shown in the hold, its blanks printed as lines (the desk's ruling 11-02 (2)).
  const empty = await blanksOfDocuments(businessId, documentIds);
  const asDraft = empty.length > 0 && await toOwnSideOnly(businessId, documentIds, contactIds);
  const blanksShown = empty.length > 0 && !asDraft;
  // Opened for whoever it goes to, before it goes, only when the letter itself goes: a DRAFT to his own client is a stamped copy.
  if (!asDraft) {
    for (const id of documentIds) {
      const open = mod?.releaseOnSend ? await mod.releaseOnSend(businessId, id, approvedBy, { blanksShown }) : true; // rule4-ok: the approving login id from the request context
      if (!open) return { why: "the document it carries could not be opened for them just now.", failed: `document #${id} could not be opened for them` };
    }
  }
  for (const id of documentIds) {
    const a = mod?.documentAttachment ? await mod.documentAttachment(businessId, id, asDraft ? { draft: true } : undefined) : "link";
    if (a === null) return { why: "the PDF of the document it carries could not be made just now. Send it again in a moment.", failed: `the PDF of document #${id} could not be made` };
    if (a !== "link") attachments.push(a);
  }
  return { attachments, asDraft, blanksShown };
}
