/**
 * What the website is written from, beyond what was typed into the product (Improvement 20).
 *
 * The realtor's site came out thin (09-27): little on file, one review. The facts were public
 * all along: his own website had the bio, the services, the listings, the photos and the
 * social links, and the web had the rest. So a build now reads:
 *
 *   1. the business's own website: the front page and up to six pages behind it most likely
 *      to carry a bio, services, listings or photos. Its words go to the writer as facts; its
 *      photos are copied into the business's library (so they stay when the other site
 *      changes, and posts and designs can use them too); its social links go on the site.
 *   2. the public web: one cited search about THIS business (web_research's "profile" mode),
 *      which leaves the business's own site out of its sources.
 *
 * Kept on the website (siteReads.ts: its values typed, its raw reads in siteContent) so a change to the site reads the same
 * facts without fetching again, and reused for a day so building twice does not pay twice.
 * Every part is bounded in time; a part that fails or runs long is left out, never guessed.
 *
 * Regex, said out loud: this file reads HTML (link and image tags, meta tags, JSON-LD) with
 * pattern matching, as businessAssets.ts already does, and picks which pages to read by words
 * in their addresses. That is parsing a known format, not judging what anything means; what
 * the words mean is the writer model's job.
 */
import { createHash } from "node:crypto";
import { ENV } from "./_core/env";
import { fetchPage, resolveOwnWebsite, sameOrigin, stripHtml } from "./businessAssets";
import { extractionDisabled, extractPhoto } from "./assetLibrary";
import { getMediaAssetsByBusinessId, insertMediaAsset } from "./db";
import { storagePut } from "./storage";
import { researchTopic } from "./webResearch";
import { optionalRead } from "./notRead";
import { SOURCE_READS } from "./entities/horizontal/website";

export const SOURCE_SOCIAL_KEYS = ["instagram", "facebook", "linkedin", "x", "youtube", "tiktok", "yelp"] as const;
export type SourceSocialKey = (typeof SOURCE_SOCIAL_KEYS)[number];

export type SiteSources = {
  at: string;
  /** The address read, when the business has a website of its own. */
  site?: string;
  /** The words on it, front page and the pages behind it. */
  text?: string;
  /** What the public web says about the business, with the sources cited. */
  publicText?: string;
  publicSources?: Array<{ title: string; url: string }>;
  social?: Partial<Record<SourceSocialKey, string>>;
  /** Photos from their own website, copied into the library: our addresses, not theirs. */
  photos?: string[];
  /** How many photos their website carries, copied or not. */
  photosFound?: number;
  /** The reads that failed or ran out of time (never "nothing there"): kept so the writer says so, and read again on the next ask. */
  failed?: SourceRead[];
  /** WHAT WAS FOUND AND NOT USED, waiting on his word (tracker 21-25 W1): a site the profile or Google names that he has not said is his,
   *  whether the web lookup waits for his yes, and how many photos a site of his carries that wait for his yes. Never on the page. */
  found?: { site?: string; webLookup?: "not_asked"; photosWaiting?: number };
};

export type SourceRead = (typeof SOURCE_READS)[number];

type Biz = {
  id: number; name?: string | null; address?: string | null; website?: string | null;
  googlePlaceId?: string | null; industry?: string | null; vertical?: string | null;
  /** His answer on outside sources (tracker 21-25 W1): the addresses he says are his, his yes to web content and to found photos. */
  siteSourcesHis?: string[] | null; siteWebContentYes?: boolean | null; siteFoundPhotosYes?: boolean | null;
};

const REUSE_MS = 24 * 60 * 60 * 1000;
/** Pages behind the front page read by default (the read runs inside a 20-second timeout); the text says how many there were. */
const PAGES_READ = 6;
/** Photos copied per gathering (each is copied and captioned inside a 25-second timeout); how many were found is kept beside them. */
const PHOTOS_COPIED = 8;
const MIN_PHOTO_BYTES = 25_000;
/** A PNG this small is almost always a logo or a graphic, not a photograph. */
const MIN_PNG_BYTES = 150_000;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

const SOCIAL_HOSTS: Array<[RegExp, SourceSocialKey]> = [
  [/(^|\.)instagram\.com$/i, "instagram"],
  [/(^|\.)(facebook\.com|fb\.com)$/i, "facebook"],
  [/(^|\.)linkedin\.com$/i, "linkedin"],
  [/(^|\.)(x\.com|twitter\.com)$/i, "x"],
  [/(^|\.)(youtube\.com|youtu\.be)$/i, "youtube"],
  [/(^|\.)tiktok\.com$/i, "tiktok"],
  [/(^|\.)yelp\.com$/i, "yelp"],
];
/** Share buttons and embeds point at the network, not at the business's own profile. */
const NOT_A_PROFILE = /\/(sharer|share|intent|plugins|dialog|embed|hashtag|search|login|signup|p\/|reel\/|watch\?)/i;

/** A profile address on a known network, or null. */
export function socialOf(href: string): [SourceSocialKey, string] | null {
  try {
    const u = new URL(href);
    // parse-only: social network hostnames
    const hit = SOCIAL_HOSTS.find(([re]) => re.test(u.hostname));
    if (!hit) return null;
    // parse-only: share and embed endpoint paths of a social network URL
    if (NOT_A_PROFILE.test(u.pathname + u.search)) return null;
    // parse-only: trailing slash in a URL path
    if (u.pathname.replace(/\/+$/, "") === "") return null;
    u.protocol = "https:";
    u.hash = "";
    return [hit[1], u.toString()];
  } catch { return null; } // parse-only: text that is not a web address
}

const attr = (tag: string, name: string): string => {
  // parse-only: an HTML attribute
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? (m[2] ?? m[3] ?? "").trim() : "";
};

/** JSON-LD blocks on a page, parsed; broken ones skipped. */
function jsonLd(html: string): unknown[] {
  const out: unknown[] = [];
  // parse-only: JSON-LD script tags
  for (const m of Array.from(html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi))) {
    try { out.push(JSON.parse(m[1])); } catch { /* not ours to fix */ }
  }
  return out;
}

/** Every value under a key, anywhere in a parsed JSON-LD tree. */
function valuesOf(node: unknown, key: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(node)) { for (const n of node) valuesOf(n, key, out); return out; }
  if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === key) out.push(...(Array.isArray(v) ? v : [v]));
      else valuesOf(v, key, out);
    }
  }
  return out;
}

const absolute = (src: string, page: string): string => {
  try {
    const u = new URL(src.trim(), page);
    if (u.protocol === "http:") u.protocol = "https:";
    return u.protocol === "https:" ? u.toString() : "";
  } catch { return ""; } // parse-only: text that is not a web address
};

/** The largest picture a srcset offers. */
const largestOf = (srcset: string): string => {
  const parts = srcset.split(",").map((p) => p.trim().split(/\s+/)).filter((p) => p[0]);
  // parse-only: image size descriptor digits
  const size = (d?: string) => Number((d ?? "").replace(/[^\d.]/g, "")) || 0;
  parts.sort((a, b) => size(b[1]) - size(a[1]));
  return parts[0]?.[0] ?? "";
};

/** An "image" that is really the page's own address (some sites fill og:image with it). */
const isPageAddress = (p: string, pageUrl: string) => {
  // parse-only: URL path and host comparison
  try { const a = new URL(p), b = new URL(pageUrl); return a.pathname.replace(/\/+$/, "") === b.pathname.replace(/\/+$/, "") && a.hostname.replace(/^www\./, "") === b.hostname.replace(/^www\./, ""); }
  catch { return false; } // parse-only: text that is not a web address
};

/**
 * One copy of each picture. Image hosts serve the same file at several sizes by a setting in
 * the address (?format=1500w, ?w=800); the first address seen for a file is kept.
 */
export function samePhotoOnce(urls: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    let key = u;
    // parse-only: hostname www prefix
    try { const x = new URL(u); key = `${x.hostname.replace(/^www\./, "")}${x.pathname}`.toLowerCase(); } catch { /* keep as is */ }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(u);
  }
  return out;
}

/** Social profiles and candidate photos on one page, in the order a visitor meets them. */
export function readPage(html: string, pageUrl: string): { social: Array<[SourceSocialKey, string]>; photos: string[] } {
  const social: Array<[SourceSocialKey, string]> = [];
  // parse-only: HTML href attributes
  for (const m of Array.from(html.matchAll(/href\s*=\s*["']([^"']+)["']/gi))) {
    const s = socialOf(absolute(m[1], pageUrl));
    if (s) social.push(s);
  }
  const ld = jsonLd(html);
  for (const v of valuesOf(ld, "sameAs")) {
    const s = typeof v === "string" ? socialOf(v) : null;
    if (s) social.push(s);
  }

  const photos: string[] = [];
  // parse-only: HTML meta tags
  for (const m of Array.from(html.matchAll(/<meta\b[^>]*>/gi))) {
    const key = (attr(m[0], "property") || attr(m[0], "name")).toLowerCase();
    if (key === "og:image" || key === "og:image:url" || key === "og:image:secure_url" || key === "twitter:image") photos.push(attr(m[0], "content"));
  }
  for (const v of valuesOf(ld, "image")) {
    if (typeof v === "string") photos.push(v);
    else if (v && typeof v === "object" && typeof (v as { url?: unknown }).url === "string") photos.push((v as { url: string }).url);
  }
  // parse-only: HTML img tags
  for (const m of Array.from(html.matchAll(/<img\b[^>]*>/gi))) {
    const tag = m[0];
    const srcset = attr(tag, "srcset") || attr(tag, "data-srcset");
    photos.push(srcset ? largestOf(srcset) : attr(tag, "data-src") || attr(tag, "data-lazy-src") || attr(tag, "src"));
  }
  const ok = photos
    .map((p) => absolute(p, pageUrl))
    // parse-only: data URLs and image file extensions
    .filter((p) => p && !/^data:/i.test(p) && !/\.(svg|gif|ico)(\?|$)/i.test(p) && !isPageAddress(p, pageUrl));
  return { social, photos: samePhotoOnce(ok) };
}

/** The front page and the pages it links to, in its own order. */
export async function readOwnSite(url: string): Promise<{ text: string; social: Partial<Record<SourceSocialKey, string>>; photos: string[] }> {
  const home = await fetchPage(url);
  // A front page that did not come is a failed read of the site, never a site with nothing on it.
  if (!home) throw new Error(`${url} did not answer`);
  const links = Array.from(new Set(
    // parse-only: HTML href attributes
    Array.from(home.matchAll(/href\s*=\s*["']([^"']+)["']/gi)).map((m) => sameOrigin(url, m[1])).filter((u): u is string => !!u && u !== url),
  ));
  // The front page's own links in the order it gives them; the words in an address never choose a page (rule 14, 10-16).
  const chosen = links.slice(0, PAGES_READ);
  if (links.length > chosen.length) console.warn(`[siteSources] ${url}: read ${chosen.length} of the ${links.length} pages the front page links to`);
  const pages = await Promise.all(chosen.map(async (u) => ({ url: u, html: await fetchPage(u) })));
  const all = [{ url, html: home }, ...pages.filter((p) => p.html)];

  const social: Partial<Record<SourceSocialKey, string>> = {};
  const photos: string[] = [];
  for (const p of all) {
    const read = readPage(p.html, p.url);
    for (const [k, v] of read.social) if (!social[k]) social[k] = v;
    photos.push(...read.photos);
  }
  const words = all.map((p) => `[${p.url}]\n${stripHtml(p.html)}`).join("\n\n");
  const text = links.length > chosen.length ? `${words}\n\n(Read the front page and ${chosen.length} of the ${links.length} pages it links to.)` : words;
  return { text, social, photos: samePhotoOnce(photos) };
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp" };

/**
 * Their photos, copied into the library. A photo already copied (same source address) is not
 * copied again. Pictures too small to be more than an icon are skipped.
 *
 * Whether a picture is a photo or site chrome (a logo, an icon, a badge) is the library's
 * vision read, the same caption call every library photo gets, run here on the copies at once
 * rather than on the next tick; one it calls not a photo is kept out of the site and the
 * library (stored as failed, so it is not copied again). No file-name word list (10-05).
 */
export async function copyPhotos(bizId: number, candidates: string[]): Promise<string[]> {
  if (!candidates.length) return [];
  // The library guards the copy: a library that cannot be read copies nothing (G8, 10-17).
  const existing = (await getMediaAssetsByBusinessId(bizId)) as Array<{ url: string; storageKey?: string | null; status?: string | null }>;
  const kept: string[] = [];
  const copied: Array<{ url: string; key: string; mime: string; size: number }> = [];
  for (const src of candidates) {
    if (kept.length + copied.length >= PHOTOS_COPIED) { console.warn(`[siteSources] biz ${bizId}: copied ${PHOTOS_COPIED} of ${candidates.length} photos found on the site`); break; }
    const tag = `library/${bizId}/site-${createHash("sha1").update(src).digest("hex").slice(0, 12)}`;
    const had = existing.find((a) => (a.storageKey ?? "").startsWith(tag));
    if (had) { if (had.status !== "failed") kept.push(had.url); continue; }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(src, { signal: ctrl.signal, redirect: "follow", headers: { "user-agent": "CramBot/1.0 (+https://example.com)" } });
      clearTimeout(timer);
      const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (!res.ok || !EXT[type]) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < (type === "image/png" ? MIN_PNG_BYTES : MIN_PHOTO_BYTES) || buf.length > MAX_PHOTO_BYTES) continue;
      const stored = await storagePut(`${tag}.${EXT[type]}`, buf, type, { bucket: ENV.supabaseMediaBucket });
      copied.push({ url: stored.url, key: stored.key, mime: type, size: buf.length });
    } catch { /* one photo that will not come is not a reason to stop */ }
  }
  // A failed read leaves the photo pending, for the tick to read again, and in the site.
  const reads = await Promise.all(copied.map((c) => (extractionDisabled() ? null : extractPhoto(c.url).catch((e) => optionalRead("a copied photo's vision read (left pending for the tick)", e)))));
  const out = [...kept];
  for (let i = 0; i < copied.length; i++) {
    const c = copied[i]!;
    const ex = reads[i];
    const notAPhoto = ex?.photo === false;
    try {
      await insertMediaAsset({
        businessId: bizId, kind: "photo", url: c.url, storageKey: c.key, mime: c.mime,
        sizeBytes: c.size, uploadedVia: "import",
        ...(ex
          ? { status: notAPhoto ? "failed" : "ready", caption: ex.caption, tags: ex.tags, quality: ex.quality, extraction: ex }
          : { status: "pending" }),
      });
    } catch { continue; }
    if (!notAPhoto) out.push(c.url);
  }
  return out;
}

/** A promise that gives up after `ms`. A time-out or a failure answers `failed`, never an empty "nothing found". */
const FAILED = Symbol("failed");
function within<T>(ms: number, p: Promise<T>): Promise<T | typeof FAILED> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(FAILED), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(FAILED); });
  });
}

const cityOf = (address?: string | null) => {
  const parts = String(address ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return parts.length >= 3 ? parts[parts.length - 2] : parts[1] ?? "";
};

/**
 * Everything public about the business, for the website. Reuses what was gathered in the
 * last day. Costs: the web search is four paid engine calls (Perplexity, OpenAI, Gemini,
 * Tavily, whichever keys are set), and each copied photo is captioned once by the library's
 * vision job.
 */
export async function gatherSources(biz: Biz, previous?: SiteSources | null): Promise<SiteSources> {
  // OUTSIDE CONTENT ONLY ON HIS WORD (tracker 21-25 W1; DECISIONS 1ck 1): his own site is one he listed; the web lookup runs only on
  // his yes to web content; photos are copied only on his yes to found photos. Nothing else outside reaches his site.
  const webYes = biz.siteWebContentYes === true, photosYes = biz.siteFoundPhotosYes === true;
  const hisList = (biz.siteSourcesHis ?? []).map((s) => s.trim()).filter(Boolean);
  // A read that failed last time is read again now, not kept for the day as if there were nothing; and a read made before his answer
  // is kept only when it holds nothing his answer leaves out (a site he has not listed, photos without his yes).
  const keptFits = (p: SiteSources) => (!p.site || hisList.length > 0) && (!p.photos?.length || photosYes) && (!p.publicText || webYes);
  if (previous?.at && !previous.failed?.length && Date.now() - Date.parse(previous.at) < REUSE_MS && keptFits(previous)) return previous;

  const failed: SourceRead[] = [];
  const got = <T>(v: T | typeof FAILED, read: SourceRead, empty: T): T => { if (v === FAILED) { failed.push(read); return empty; } return v; };
  const sites = got(await within(8000, resolveOwnWebsite({ ...biz, name: biz.name ?? "" })), "finding their website", { his: "", found: "" });
  // parse-only: URL scheme
  const withScheme = (s: string) => (s && !/^https?:\/\//i.test(s) ? `https://${s}` : s);
  const url = withScheme(sites.his);
  // Each kind on file, never one in place of the other (BUILD-1031 rule 4); none on file is none.
  const kind = [biz.vertical, biz.industry !== "other" ? biz.industry : ""].filter(Boolean).join(", ");
  const city = cityOf(biz.address);

  const none = { text: "", social: {}, photos: [] as string[] };
  const [ownRead, foundRead] = await Promise.all([
    url ? within(20_000, readOwnSite(url)) : Promise.resolve(none),
    biz.name && webYes
      ? within(30_000, researchTopic(`${biz.name}${biz.address ? `, ${biz.address}` : ""}`, "profile", [kind, city ? `in ${city}` : ""].filter(Boolean).join(" ") || undefined, url || undefined))
      : Promise.resolve(null),
  ]);
  const own = got(ownRead, "reading their website", none);
  const found = got(foundRead, "the public web search", null);
  const photos = photosYes ? got(await within(25_000, copyPhotos(biz.id, own.photos)), "copying their photos", [] as string[]) : [];
  const foundNotUsed = {
    ...(sites.found ? { site: withScheme(sites.found) } : {}),
    ...(!webYes && biz.name ? { webLookup: "not_asked" as const } : {}),
    ...(!photosYes && own.photos.length ? { photosWaiting: own.photos.length } : {}),
  };

  const sources: SiteSources = {
    at: new Date().toISOString(),
    ...(url ? { site: url } : {}),
    ...(own.text ? { text: own.text } : {}),
    ...(found?.text ? { publicText: found.text, publicSources: found.sources.map((s) => ({ title: s.title, url: s.url })) } : {}),
    ...(Object.keys(own.social).length ? { social: own.social } : {}),
    ...(photos.length ? { photos } : {}),
    ...(own.photos.length ? { photosFound: own.photos.length } : {}),
    ...(failed.length ? { failed } : {}),
    ...(Object.keys(foundNotUsed).length ? { found: foundNotUsed } : {}),
  };
  console.log(`[siteSources] biz ${biz.id}: site=${url || "none"}${failed.length ? ` FAILED=${failed.join(",")}` : ""} text=${own.text.length} public=${found?.text?.length ?? 0} social=${Object.keys(own.social).join(",") || "none"} photos=${photos.length}`);
  return sources;
}

/** The sources as facts for the writer. Empty when nothing was found; a read that failed is said, never left to read as nothing there. */
export function sourcesAsFacts(s: SiteSources | null | undefined): string {
  if (!s) return "";
  const social = Object.entries(s.social ?? {}).map(([k, v]) => `${k}: ${v}`);
  return [
    s.failed?.length ? `Not read this time (${s.failed.join(", ")} failed or ran out of time; it is read again on the next ask). That is not the same as nothing being there: do not say they have no website, photos or public mentions.` : "",
    s.text ? `From their own website (${s.site ?? ""}):\n${s.text}` : "",
    s.publicText ? `What the public web says about them (cited):\n${s.publicText}${s.publicSources?.length ? `\nSources: ${s.publicSources.map((x) => x.url).join(", ")}` : ""}` : "",
    social.length ? `Their social profiles:\n${social.join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}
