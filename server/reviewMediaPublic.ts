import type { Express, Request, Response } from "express";
import express from "express";
import { storagePut, isStorageConfigured } from "./storage";

// PUBLIC upload endpoint for audio/video reviews recorded in the browser
// (MediaRecorder). Streams the blob to Supabase Storage and returns a public URL
// the client then attaches to a feedback row via reviewAssist.postPublic.
export function registerReviewMediaRoutes(app: Express) {
  app.post(
    "/api/review-media/:businessId",
    express.raw({ type: () => true, limit: "40mb" }),
    async (req: Request, res: Response) => {
      try {
        if (!isStorageConfigured()) return res.status(503).json({ error: "media storage not configured" });
        const bizId = Number(req.params.businessId);
        const buf = req.body as Buffer;
        if (!bizId || !Buffer.isBuffer(buf) || buf.length === 0) return res.status(400).json({ error: "no media" });
        const ct = String(req.headers["content-type"] || "application/octet-stream");
        // parse-only: file name / extension / MIME
        const ext = ct.includes("mp4") ? "mp4" : ct.includes("video") ? "webm" : ct.includes("mpeg") || ct.includes("mp3") ? "mp3" : ct.includes("wav") ? "wav" : "webm";
        const stamp = `${bizId}-${buf.length}-${Math.round(buf[0] + buf[buf.length - 1])}`; // no Date.now needed; content-derived
        const key = `reviews/${bizId}/${stamp}-${req.socket.remotePort ?? 0}.${ext}`;
        const { url } = await storagePut(key, buf, ct);
        // parse-only: file name / extension / MIME
        res.json({ url, kind: ct.includes("video") ? "video" : "audio" });
      } catch (e: any) {
        res.status(500).json({ error: e?.message || "upload failed" });
      }
    },
  );
}
