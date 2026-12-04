/**
 * Open the file a review item carries, a fresh, short-lived link on every click.
 *
 * WHY A ROUTE AND NOT A STORED LINK
 *
 * A filled contract is private, so its file lives in a private bucket and is shown through a
 * signed URL that expires. A card in the chat feed, though, stays there for good: a signed
 * link written onto it works for fifteen minutes and then becomes a dead button in the
 * owner's history. So cards and the "To read" list point HERE, a stable address that checks
 * who is asking and signs a new link at the moment they click.
 *
 * Ownership is enforced by the lookup itself: the item is searched for among THIS business's
 * reviews, so another tenant's id simply finds nothing.
 */
import type { Express, Request, Response } from "express";
import { verifyToken } from "./_core/auth";
import { COOKIE_NAME } from "../shared/const";
import { getBusinessByUserId, getDb } from "./db";
import { optionalRead } from "./notRead";
import { and, eq, isNull } from "drizzle-orm";
import { businessDocuments } from "../drizzle/schema";
import { reviewById } from "./reviewQueue";
import { storageGetSignedUrl } from "./storage";
import { outsideScope, withBusinessScope } from "./tenant";

/** Where a card or list sends the owner to open a review item's file. */
export const reviewFileHref = (reviewId: number, opts: { download?: boolean } = {}) =>
  `/api/review-file/${reviewId}${opts.download ? "?download=1" : ""}`;

export function registerReviewFileRoute(app: Express): void {
  app.get("/api/business-file/:id", async (req: Request, res: Response) => {
    const token = req.cookies?.[COOKIE_NAME];
    // A token that does not verify is a sign-in, as before; named, never a bare swallow (G8, 10-17).
    const user = token ? await outsideScope(() => verifyToken(token)).catch((e) => optionalRead("the sign-in token (it is asked again)", e)) : null;
    if (!user) return res.redirect(`/signin?return=${encodeURIComponent(req.originalUrl)}`);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).send("That link is not valid.");
    let biz: Awaited<ReturnType<typeof getBusinessByUserId>>;
    try { biz = await outsideScope(() => getBusinessByUserId(user.userId)); } catch (e) {
      console.error(`[business-file] the account could not be read for ${id}:`, (e as Error)?.message);
      return res.status(502).send("Couldn't open that file right now, try again in a moment.");
    }
    if (!biz) return res.status(404).send("No business found.");
    const bizId = biz.id;
    const doc = await withBusinessScope(bizId, async () => {
      const db = await getDb();
      if (!db) return "unread" as const;
      const [row] = await db.select({ fileKey: businessDocuments.fileKey, fileName: businessDocuments.fileName }).from(businessDocuments)
        .where(and(isNull(businessDocuments.removedAt), eq(businessDocuments.businessId, bizId), eq(businessDocuments.id, id))).limit(1);
      return row;
    });
    if (doc === "unread") return res.status(502).send("Couldn't open that file right now, try again in a moment.");
    if (!doc?.fileKey) return res.status(404).send("That file isn't available. It may have been uploaded before files were kept.");
    try {
      let url = await storageGetSignedUrl(doc.fileKey, 15 * 60);
      // parse-only: URL / tel link format
      if (req.query.download) url += `${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(doc.fileName)}`; // Rule 4: the name is NOT NULL; never a made-up one
      return res.redirect(url);
    } catch (e: any) {
      console.error(`[business-file] could not sign ${id}:`, e?.message);
      return res.status(502).send("Couldn't open that file right now, try again in a moment.");
    }
  });

  app.get("/api/review-file/:id", async (req: Request, res: Response) => {
    const token = req.cookies?.[COOKIE_NAME];
    const user = token ? await outsideScope(() => verifyToken(token)).catch((e) => optionalRead("the sign-in token (it is asked again)", e)) : null;
    if (!user) return res.redirect(`/signin?return=${encodeURIComponent(req.originalUrl)}`);

    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).send("That link is not valid.");

    let biz: Awaited<ReturnType<typeof getBusinessByUserId>>;
    try { biz = await outsideScope(() => getBusinessByUserId(user.userId)); } catch (e) {
      console.error(`[review-file] the account could not be read for ${id}:`, (e as Error)?.message);
      return res.status(502).send("Couldn't open that file right now, try again in a moment.");
    }
    if (!biz) return res.status(404).send("No business found.");

    const bizId = biz.id;
    const row = await withBusinessScope(bizId, () => reviewById(bizId, id));
    const fileKey = row?.fileKey;
    if (!fileKey) {
      return res.status(404).send("That file isn't available. It may have been made before files were kept.");
    }

    try {
      let url = await storageGetSignedUrl(fileKey, 15 * 60);
      // Supabase serves a signed object as an attachment when asked, named for the document,
      // which is what "Download for DocuSign" means.
      if (req.query.download) {
        // parse-only: slug / file name characters
        const name = `${(row!.title || "document").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "document"}.pdf`;
        // parse-only: URL / tel link format
        url += `${url.includes("?") ? "&" : "?"}download=${encodeURIComponent(name)}`;
      }
      return res.redirect(url);
    } catch (e: any) {
      console.error(`[review-file] could not sign ${id}:`, e?.message);
      return res.status(502).send("Couldn't open that file right now, try again in a moment.");
    }
  });
}
