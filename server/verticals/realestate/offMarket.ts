/**
 * Off-market deals and the acknowledgment gate on their document links.
 *
 * An off-market offering trades on discretion: the seller has not listed, and the deal
 * exists only as long as the paper does not travel. The share link is where discretion
 * actually leaks, so the gate lives there: a document flagged off-market does not render
 * at /d/:slug until the reader types their name, and the acknowledgment, who, when,
 * which document, is recorded on the deliverable row before the content is served.
 *
 * What this deliberately is NOT: a signature, a legal NDA, or an access control. The
 * slug is still the only secret, and a typed name proves nothing about who typed it.
 * It is a recorded acknowledgment step, the same thing a broker gets by emailing "please
 * confirm you'll keep this confidential" before attaching the OM, minus the email round
 * trip. The gate page says exactly that and no more.
 *
 * Storage is the deliverable's own typed column `offMarket` and its acknowledgments' rows (deliverableAcknowledgments,
 * step 6) and the deal's typed day `offMarketOn` (migration 0043; set by the deal's op
 * off_market, entities/dealOps.ts). The "[off-market]" line older deals carry in their
 * notes was copied into that day by the migration; notes are never read for it.
 */
import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { deals } from "../../../drizzle/schema";
import { getDb, updateDeliverable } from "../../db";
import { ENV } from "../../_core/env";
import { esc } from "../../micrositePublic";
import { linkSecret } from "../../_core/settings";

/** Whether a deal is off-market: its typed day is set. */
export function dealIsOffMarket(deal: { offMarketOn?: string | null } | null | undefined): boolean {
  return deal?.offMarketOn != null;
}

function deliverableIsOffMarket(doc: { offMarket?: boolean | null } | null | undefined): boolean {
  return doc?.offMarket === true;
}

/**
 * GATED BY ITS OWN FLAG OR BY ITS DEAL, AS IT IS SERVED (the test lane on #3612, 10-13: a letter drafted on a company's
 * deal after the listing was marked was filed with no flag, and a negotiation page written again dropped its flag, so
 * both opened with no name asked). A document on a deal marked off-market is gated whatever its own inputs say. A read
 * of the deal that fails gates it: shown to nobody unasked is the safe side for a confidential paper.
 */
export async function documentIsGated(doc: { businessId?: number | null; offMarket?: boolean | null; dealId?: number | null } | null | undefined): Promise<boolean> {
  if (deliverableIsOffMarket(doc)) return true;
  const dealId = Number(doc?.dealId);
  if (!doc?.businessId || !Number.isInteger(dealId) || dealId <= 0) return false;
  try {
    const db = await getDb();
    if (!db) return true;
    const [row] = await db.select({ offMarketOn: deals.offMarketOn }).from(deals).where(and(eq(deals.businessId, doc.businessId), eq(deals.id, dealId))).limit(1);
    return dealIsOffMarket(row ?? null);
  } catch {
    return true;
  }
}

/**
 * ONE MORE ACKNOWLEDGMENT, ITS OWN ROW (deliverableAcknowledgments, step 6): who typed it and when, after every one before;
 * the document's own line on the record of changes with it (through its store), in one transaction.
 */
export async function recordAcknowledgment(
  doc: { id: number; businessId: number },
  name: string,
): Promise<void> {
  const { inOneTransaction } = await import("../../tenant");
  const { addChild } = await import("../../entities/childRows");
  const { deliverableAcknowledgments } = await import("../../../drizzle/schema");
  await inOneTransaction(doc.businessId, async () => {
    await addChild({ table: deliverableAcknowledgments, parent: deliverableAcknowledgments.deliverableId, business: deliverableAcknowledgments.businessId,
      position: deliverableAcknowledgments.position, removedAt: deliverableAcknowledgments.removedAt }, doc.businessId, doc.id,
      { name: name.trim().slice(0, 120), acknowledgedAt: new Date() });
    await updateDeliverable(doc.businessId, doc.id, { updatedAt: new Date() });
  });
}

// ─── The pass token ─────────────────────────────────────────────────────────────
//
// After acknowledging, the reader is redirected to the document with a token that lets
// this one page render. The token is an HMAC over the slug and the calendar day, so it
// expires on its own and never needs storing; yesterday's is accepted too, so a reader
// acknowledging at midnight is not bounced back to the form. A forwarded post-ack URL
// therefore skips the gate for a day at most, the honest limit of a gate whose only
// secret is the link itself.

function dayStamp(offsetDays: number): string {
  const d = new Date(Date.now() - offsetDays * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function ndaToken(slug: string, offsetDays = 0): string {
  return createHmac("sha256", linkSecret(ENV.jwtSecret)).update(`nda|${slug}|${dayStamp(offsetDays)}`).digest("hex").slice(0, 32);
}

export function ndaTokenOk(token: unknown, slug: string): boolean {
  if (typeof token !== "string" || !token) return false;
  return token === ndaToken(slug, 0) || token === ndaToken(slug, 1);
}

// ─── The gate page ──────────────────────────────────────────────────────────────

/**
 * What stands between the link and the document. Title only, nothing of the content
 * renders here. The copy says plainly what typing a name does and does not do.
 */
export function ndaGateHtml(doc: { title: string; slug: string }, note?: string): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(doc.title)}: confidential</title>
<meta name="robots" content="noindex" />
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F4F6F9; color: #14202C; margin: 0; padding: 0 16px; }
  .card { max-width: 480px; margin: 12vh auto; background: #fff; border-radius: 12px; padding: 32px 28px; box-shadow: 0 2px 18px rgba(20,32,44,.10); }
  h1 { font-size: 20px; margin: 0 0 6px; line-height: 1.3; }
  p { color: #5B6B7C; font-size: 14px; line-height: 1.6; margin: 0 0 18px; }
  .note { color: #A04020; font-size: 13px; margin: 0 0 12px; }
  input { width: 100%; box-sizing: border-box; font: inherit; font-size: 15px; padding: 10px 12px; border: 1px solid #E3E8EF; border-radius: 8px; margin-bottom: 14px; transition: border-color .15s, box-shadow .15s; }
  input:focus { outline: none; border-color: #0F2B46; box-shadow: 0 0 0 3px rgba(15,43,70,.15); }
  button { width: 100%; font: inherit; font-size: 15px; font-weight: 600; padding: 11px; border: 0; border-radius: 8px; background: #0F2B46; color: #fff; cursor: pointer; transition: background .15s; }
  button:hover { background: #16395C; }
  button:active { background: #0C2338; }
  button:focus-visible { outline: 2px solid #0F2B46; outline-offset: 2px; }
</style></head>
<body>
  <div class="card">
    <h1>${esc(doc.title)}</h1>
    <p>This document concerns an off-market offering and is shared in confidence.
    Type your name to acknowledge that, and it will open. Your name and the time are
    recorded with the document. This is a recorded acknowledgment, not a signature.</p>
    ${note ? `<p class="note">${esc(note)}</p>` : ""}
    <form method="POST" action="/d/${encodeURIComponent(doc.slug)}/nda">
      <input name="name" placeholder="Your full name" autocomplete="name" maxlength="120" required />
      <button type="submit">Acknowledge and open</button>
    </form>
  </div>
</body></html>`;
}
