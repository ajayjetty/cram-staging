// Serve Google Places photos WITHOUT publishing the API key.
//
// Google's photo endpoint authenticates by query param, so the obvious
// `…/photo?photo_reference=…&key=<KEY>` cannot be given to an `<img src>`: the key is a
// platform-level secret shared by every business on Cram, and putting it in markup
// hands it to anyone who opens devtools (or scrapes a public page). That is exactly what
// used to happen, onboarding saved the keyed URL into `businesses.googlePhotoUrl`, which
// renders on public review/invite pages.
//
// This route takes only the opaque photo_reference, fetches the bytes server-side, and
// streams them back. The key never leaves the process.
//
// It also caches. Places photos are billed per request, and a partner carousel re-renders
// the same five businesses constantly; without a cache every scroll would be a new charge.
// The reference is stable and the underlying image effectively immutable, so a long
// browser cache plus a small in-process LRU is safe and cheap.

import type { Express, Request, Response } from "express";

const KEY = () => process.env.GOOGLE_MAPS_API_KEY || "";
const GOOGLE_PHOTO = "https://maps.googleapis.com/maps/api/place/photo";

/** Small in-process cache: a handful of partner photos, re-fetched at most hourly.
 *  Bounded so a long-running server can't grow unboundedly on unique references. */
const CACHE_TTL_MS = 60 * 60 * 1000; // 1h
const CACHE_MAX = 64;
const cache = new Map<string, { body: Buffer; type: string; at: number }>();

function cacheGet(key: string) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) { cache.delete(key); return null; }
  // Refresh recency (Map keeps insertion order → delete+set moves to the end).
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function cacheSet(key: string, body: Buffer, type: string) {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { body, type, at: Date.now() });
}

export function registerPlacePhotoRoute(app: Express): void {
  app.get("/api/place-photo", async (req: Request, res: Response) => {
    try {
      const ref = String(req.query.ref ?? "").trim();
      // Width is clamped rather than trusted: an unbounded `maxwidth` is both a bigger
      // Google bill and a trivial way to make us fetch huge images on demand.
      const wRaw = Number(req.query.w ?? 800);
      const width = Number.isFinite(wRaw) ? Math.min(Math.max(Math.round(wRaw), 80), 1600) : 800;

      if (!ref) return res.status(400).end();
      // Google's references are long opaque tokens; reject anything that isn't one so
      // this can't be used to make us fetch arbitrary URLs.
      // parse-only: validates the shape of a Google photo reference token
      if (ref.length > 512 || /[^A-Za-z0-9_\-]/.test(ref)) return res.status(400).end();
      if (!KEY()) return res.status(404).end(); // Places not configured, no photo, not an error

      const cacheKey = `${ref}:${width}`;
      const hit = cacheGet(cacheKey);
      if (hit) {
        res.setHeader("Content-Type", hit.type);
        res.setHeader("Cache-Control", "public, max-age=86400, immutable");
        res.setHeader("X-Cache", "HIT");
        return res.end(hit.body);
      }

      const url = `${GOOGLE_PHOTO}?maxwidth=${width}&photo_reference=${encodeURIComponent(ref)}&key=${KEY()}`;
      const upstream = await fetch(url, { redirect: "follow" });
      if (!upstream.ok) return res.status(upstream.status === 404 ? 404 : 502).end();

      const type = upstream.headers.get("content-type") || "image/jpeg";
      // Only ever hand back an image, whatever Google returned.
      if (!type.startsWith("image/")) return res.status(502).end();

      const body = Buffer.from(await upstream.arrayBuffer());
      cacheSet(cacheKey, body, type);

      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", "public, max-age=86400, immutable");
      res.setHeader("X-Cache", "MISS");
      return res.end(body);
    } catch (err) {
      console.error("[place-photo] failed:", err);
      return res.status(500).end();
    }
  });
}
