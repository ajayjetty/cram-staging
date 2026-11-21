/**
 * HIS PHOTOS PRIVATE, A PUBLIC COPY ONLY WHEN USED ON SOMETHING PUBLIC (the owner's yes, 10-25). Shared code: it names no trade.
 *   - STORED PRIVATE: a photo or video he sends in chat or adds to his Library, and a photo the work's code takes out of one of his
 *     documents, is stored in the private bucket (storePrivate: privateAt set, no public address on its row). He sees it through a
 *     short-lived signed link (shownUrl), on the web and the phone alike.
 *   - A PUBLIC COPY ON PUBLIC USE: the first time one goes on something public (a page, a post, a design, a document, an ad, his
 *     site), publicUrlFor makes its public copy in the public bucket, a photo's location and camera details taken out (photoClean.ts),
 *     and keeps it on its own row (publicUrl, publicKey, publicAt, 0178). Later uses take the same copy. A photo whose format cannot be
 *     cleaned gets none: it is said, never put on anything public as it is.
 *   - A file stored before 0178 in a public bucket (privateAt null) is used by its own address, as before, until the move script
 *     (scripts/photos-private/move.ts, on his go) moves it.
 */
import { optionalRead } from "./notRead";
import { and, eq } from "drizzle-orm";
import { mediaAssets } from "../drizzle/schema";
import { getDb } from "./db";

type Media = { id: number; businessId: number; kind: string; url: string; storageKey?: string | null; mime?: string | null; privateAt?: Date | string | null; publicUrl?: string | null };

/** How long a link to one of his private files opens it, in seconds (as his knowledge's private photos: 10 minutes). */
export const PRIVATE_LINK_SECONDS = 600;

/** Is its file private (in the private bucket)? Pure. */
export const isPrivate = (m: Pick<Media, "privateAt">): boolean => m.privateAt != null;

/** One of his photos or videos stored private: its key ("bucket/path") and an empty address (a private file has none to hand out). */
export async function storePrivate(path: string, bytes: Buffer, mime: string): Promise<{ key: string; url: string; privateAt: Date }> {
  const { storagePut } = await import("./storage");
  const { ENV } = await import("./_core/env");
  const { key } = await storagePut(path, bytes, mime, { bucket: ENV.supabaseDocsBucket });
  return { key, url: "", privateAt: new Date() };
}

/** What his own screens show: a private file by a fresh short-lived signed link, any other by its address. Null when it has no file. */
export async function shownUrl(m: Pick<Media, "url" | "storageKey" | "privateAt">): Promise<string | null> {
  if (!isPrivate(m)) return m.url || null;
  if (!m.storageKey) return null;
  const { storageGetSignedUrl } = await import("./storage");
  return storageGetSignedUrl(m.storageKey, PRIVATE_LINK_SECONDS).catch((e) => optionalRead("storageGetSignedUrl (an empty answer is used in its place)", e) ?? null);
}

/**
 * THE ADDRESS A PUBLIC THING USES FOR ONE OF HIS PHOTOS OR VIDEOS: its own when it is not private; else its public copy, made now
 * the first time (a photo cleaned of its location and camera details; a video as it is), kept on its row. Returns why when there can
 * be none (a photo format that cannot be cleaned, a file that cannot be read): the caller says so and puts nothing public.
 */
export async function publicUrlFor(businessId: number, m: Media): Promise<{ url: string } | { why: string }> {
  if (!isPrivate(m)) return m.url ? { url: m.url } : { why: "it has no file" };
  if (m.publicUrl) return { url: m.publicUrl };
  if (!m.storageKey) return { why: "its file could not be read" };
  const { storageGetBytes, storagePut } = await import("./storage");
  const { ENV } = await import("./_core/env");
  let bytes: Buffer;
  try { bytes = await storageGetBytes(m.storageKey); } catch { return { why: "its file could not be read just now" }; }
  let out: { bytes: Buffer; mime: string };
  if (m.kind === "photo") {
    const { publicCopy } = await import("./photoClean");
    const clean = publicCopy(bytes);
    if (!clean) return { why: "its format cannot be cleaned of its location and camera details here (a JPEG, PNG or WebP can)" };
    out = clean;
  // rule4-ok: the public copy's content type when the file kept none, its bytes as they are; never stored as his value
  } else out = { bytes, mime: m.mime ?? "video/mp4" };
  // parse-only: the file's own extension, from its stored key
  const ext = (String(m.storageKey).match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? (out.mime === "image/png" ? "png" : out.mime === "image/webp" ? "webp" : "jpg")).toLowerCase();
  let stored: { key: string; url: string };
  try { stored = await storagePut(`public/${businessId}/${m.id}.${ext}`, out.bytes, out.mime, { bucket: ENV.supabaseMediaBucket }); }
  catch { return { why: "its public copy could not be stored just now" }; }
  const d = await getDb();
  if (!d) throw new Error("Database not available");
  await d.update(mediaAssets).set({ publicUrl: stored.url, publicKey: stored.key, publicAt: new Date() } as never).where(and(eq(mediaAssets.businessId, businessId), eq(mediaAssets.id, m.id)));
  console.log(`[photos] biz=${businessId} media #${m.id}: its public copy made for something public`);
  return { url: stored.url };
}

/** The public addresses of several, in order; the ones with none left out, each with why (for the caller to say). */
export async function publicUrlsFor(businessId: number, ms: Media[]): Promise<{ urls: string[]; notPublic: Array<{ id: number; why: string }> }> {
  const urls: string[] = [], notPublic: Array<{ id: number; why: string }> = [];
  for (const m of ms) { const r = await publicUrlFor(businessId, m); if ("url" in r) urls.push(r.url); else notPublic.push({ id: m.id, why: r.why }); }
  return { urls, notPublic };
}

/** The address a public thing already has for it, without making one (a page read by a visitor never writes): null when none yet. */
export const publicUrlIfMade = (m: Media): string | null => (isPrivate(m) ? m.publicUrl ?? null : m.url || null);
