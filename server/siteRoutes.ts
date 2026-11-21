/**
 * The website's public routes (New feature 17), beside /p/:id itself (livePagePublic.ts):
 *
 *   GET  /p/:id/live                 the moving part (rating, offers, news, events) as HTML
 *                                    fragments, for the page's once-a-minute refresh
 *   POST /api/site/:id/video-review  a visitor's video review: stored, HELD, and put in the
 *                                    owner's "Needs your yes"; it shows on the site only
 *                                    after the owner approves it
 *
 * PUBLIC and UNAUTHENTICATED. The upload is size- and type-checked and limited per visitor;
 * nothing a visitor sends is shown until the owner says yes.
 */
import { backgroundWriteFailed } from "./notRead";
import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { getBusinessById, insertAiTask, insertFeedItem, insertMediaAsset, updateMediaAsset } from "./db";
import { renderLivePart, siteView, type SiteBiz } from "./siteBuilder";
import { storagePut } from "./storage";

const MAX_MB = 40;
const PER_HOUR = 3;
const recent = new Map<string, number[]>();

/** True when this visitor has sent fewer than PER_HOUR videos to this business this hour. */
function allowed(key: string): boolean {
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= PER_HOUR) { recent.set(key, list); return false; }
  list.push(now);
  recent.set(key, list);
  if (recent.size > 5000) recent.clear();
  return true;
}

/** Payload marker on the held task, read by the tasks approve and reject steps. */
export type SiteVideoReviewPayload = { siteVideoReview: true; assetId: number; url: string };
export function isSiteVideoReviewTask(payload: unknown): payload is SiteVideoReviewPayload {
  const p = payload as { siteVideoReview?: unknown; assetId?: unknown } | null;
  return !!p && p.siteVideoReview === true && typeof p.assetId === "number";
}

/** Approve: the video goes on the website. Reject: it never does. */
export async function decideSiteVideoReview(businessId: number, payload: SiteVideoReviewPayload, yes: boolean): Promise<void> {
  // His yes makes its public copy (photoPublic.ts) before it is shown; a video stored before 0178 (public already) is used as it is.
  if (yes) {
    const { getMediaAssetsByBusinessId } = await import("./db");
    const m = (await getMediaAssetsByBusinessId(businessId)).find((x) => x.id === payload.assetId);
    const pub = m ? await (await import("./photoPublic")).publicUrlFor(businessId, m as never) : { why: "it is no longer on file" };
    if (!("url" in pub)) {
      await insertFeedItem({ businessId, feedType: "task_update", agentType: "reputation", content: `The video review could not go on your website: ${pub.why}.` } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      return;
    }
  }
  await updateMediaAsset(businessId, payload.assetId, { status: yes ? "ready" : "rejected" } as never);
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "reputation",
    content: yes ? "The video review is on your website now." : "The video review was set aside; it will not appear on your website.",
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
}

export function registerSiteRoutes(app: Express) {
  app.get("/p/:businessId/live", async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.businessId);
      const biz = Number.isInteger(id) && id > 0 ? await getBusinessById(id) : null;
      if (!biz) { res.status(404).json({}); return; }
      // The moving part of his home: public only on his yes, as his home is (sitePublic.ts), or for him signed in (draftAccess.ts).
      const { siteOpen } = await import("./sitePublic");
      const { signedInBusinessOf } = await import("./draftAccess");
      if ((await signedInBusinessOf(req)) !== id && !(await siteOpen(id))) { res.status(404).json({}); return; }
      const parts = renderLivePart(await siteView(biz as unknown as SiteBiz));
      res.set("Cache-Control", "no-store").json(parts);
    } catch (e) {
      console.error("[siteRoutes] live", e instanceof Error ? e.message : e);
      res.status(500).json({});
    }
  });

  app.post("/api/site/:businessId/video-review", async (req: Request, res: Response) => {
    try {
      const id = Number(req.params.businessId);
      const biz = Number.isInteger(id) && id > 0 ? await getBusinessById(id) : null;
      if (!biz) { res.status(404).json({ error: "This page isn't available." }); return; }
      const body = (req.body ?? {}) as { name?: unknown; text?: unknown; mimeType?: unknown; contentBase64?: unknown };
      // parse-only: whitespace and character cleanup for display
      const name = typeof body.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      // parse-only: whitespace and character cleanup for display
      const words = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim().slice(0, 400) : "";
      const mime = typeof body.mimeType === "string" ? body.mimeType.trim().toLowerCase() : "";
      if (!name) { res.status(400).json({ error: "Please add your name." }); return; }
      // parse-only: file extension or MIME type
      if (!/^video\/[a-z0-9.+-]+$/.test(mime)) { res.status(400).json({ error: "Please send a video." }); return; }
      if (typeof body.contentBase64 !== "string" || !body.contentBase64) { res.status(400).json({ error: "The video did not arrive. Please try again." }); return; }
      const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
      if (!allowed(`${id}|${ip}`)) { res.status(429).json({ error: "Thank you. You have sent a few already; please try again later." }); return; }
      const bytes = Buffer.from(body.contentBase64, "base64");
      if (!bytes.length) { res.status(400).json({ error: "The video is empty." }); return; }
      if (bytes.length > MAX_MB * 1024 * 1024) { res.status(413).json({ error: `That video is over ${MAX_MB} MB. A shorter one works best.` }); return; }
      // parse-only: file extension or MIME type
      const ext = (mime.split("/")[1] ?? "mp4").replace(/[^a-z0-9]/g, "").slice(0, 8) || "mp4";
      // PRIVATE UNTIL HIS YES (the owner's yes, 10-25): a visitor's video is stored in the private bucket; at his yes it gets its public
      // copy and goes on his site (decideSiteVideoReview); turned down, it never has a public address.
      const stored = await (await import("./photoPublic")).storePrivate(`site-reviews/${id}/${Date.now()}.${ext}`, bytes, mime);
      const caption = words ? `${name}: ${words}` : name;
      const asset = await insertMediaAsset({
        businessId: id, kind: "video", url: stored.url, privateAt: stored.privateAt, storageKey: stored.key, mime, sizeBytes: bytes.length,
        uploadedVia: "visitor", status: "held", caption, tags: ["video_review"],
      } as never) as { id: number } | undefined;
      if (!asset?.id) throw new Error("the video was stored but not recorded");
      const payload: SiteVideoReviewPayload = { siteVideoReview: true, assetId: asset.id, url: stored.url };
      await insertAiTask({
        businessId: id, agentType: "reputation" as never,
        title: `Video review from ${name}`,
        description: words ? `"${words}" A visitor recorded a video review on your website. Approve it to show it there.` : "A visitor recorded a video review on your website. Approve it to show it there.",
        status: "awaiting_approval" as never, priority: "medium" as never,
        payload: payload as never,
      } as never);
      res.json({ ok: true });
    } catch (e) {
      console.error("[siteRoutes] video review", e instanceof Error ? e.message : e);
      res.status(500).json({ error: "That did not go through. Please try again." });
    }
  });
}
