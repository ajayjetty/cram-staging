// What a business's own website says: its pages fetched (fetchPage, with sameOrigin and
// stripHtml for the links and text), the summary kept on the profile (assetsSummary,
// mergeSiteSummary), and finding the site in the first place (resolveOwnWebsite). The
// per-turn read of the whole site that fed the old planner's prompt went with the planner
// (Improvement 35).

const FETCH_TIMEOUT_MS = 8000;

export function sameOrigin(base: string, href: string): string | null {
  try {
    const u = new URL(href, base);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    // "www." or not is the same site: a site that links to itself without it (while its
    // address on file has it) had every page behind its front door dropped.
    const host = (h: string) => h.toLowerCase().replace(/^www\./, ""); // parse-only: a host name's www
    if (host(u.hostname) !== host(new URL(base).hostname)) return null;
    if (/\.(png|jpe?g|gif|svg|webp|css|js|ico|pdf|zip|mp4|mp3)$/i.test(u.pathname)) return null; // parse-only: a file name's extension
    u.hash = "";
    return u.toString();
  } catch { return null; } // parse-only: text that is not a web address
}

export function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ") // parse-only: HTML syntax
    .replace(/<style[\s\S]*?<\/style>/gi, " ") // parse-only: HTML syntax
    .replace(/<[^>]+>/g, " ") // parse-only: HTML syntax
    .replace(/&nbsp;/gi, " ") // parse-only: HTML entity
    .replace(/\s+/g, " ") // parse-only: whitespace tidy
    .trim();
}

export async function fetchPage(url: string): Promise<string> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    try {
      // Each address is checked before it is fetched, a redirect's too: only the public
      // internet, never our own network (publicUrl.ts). Redirects are followed by hand so a
      // public page cannot send the fetch on to an internal address.
      let at = url;
      for (let hop = 0; hop < 6; hop++) {
        if (!(await isPublicHttpUrl(at))) return "";
        const res = await fetch(at, {
          signal: ctrl.signal, redirect: "manual",
          headers: { "user-agent": "CramBot/1.0 (+https://example.com)" },
        });
        const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
        if (next) { at = new URL(next, at).toString(); continue; }
        if (!res.ok) return "";
        if (!/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "")) return ""; // parse-only: a MIME type
        return await res.text(); // the whole page: it is already downloaded, so a cut saved nothing and hid its text
      }
      return "";
    } finally { clearTimeout(timer); }
  } catch (e) { optionalRead("a page of the business's own website", e); return ""; }
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// ── Finding the site in the first place ─────────────────────────────────────

import { isPublicHttpUrl } from "./publicUrl";
import { placeDetails as _placeDetails, cleanWebsiteUrl as _cleanWebsiteUrl } from "./places";
import { optionalRead } from "./notRead";

const siteCache = new Map<number, { at: number; value: string }>();

/**
 * The owner's website, however we can get it.
 *
 * Two sources: their own profile, then the Google listing their profile names by place id.
 * No search by their name picks a listing for them (rule 14: a record is found by its id);
 * with neither on file, there is no website to read. Resolved at request time and cached.
 */
/**
 * HIS SITE IS THE ONE HE SAYS IS HIS (tracker 21-25 W1; TRACE items 1, 3: the profile held another firm's address and its text,
 * photos and links went on his site): `his` is the first address he listed as his own (siteSourcesHis); the profile's website, or
 * else the Google place's, is `found`, never his until he lists it. By typed addresses; no word of a page is read.
 */
export async function resolveOwnWebsite(biz: {
  id: number;
  name: string;
  address?: string | null;
  website?: string | null;
  googlePlaceId?: string | null;
  siteSourcesHis?: string[] | null;
}): Promise<{ his: string; found: string }> {
  const his = (biz.siteSourcesHis ?? []).map((s) => s.trim()).filter(Boolean);
  const candidate = await profileOrPlaceWebsite(biz);
  const isHis = !!candidate && his.some((h) => sameSite(h, candidate));
  return { his: his[0] ?? "", found: candidate && !isHis ? candidate : "" };
}

/** The same site, by its host (www. and the scheme left off). Parse-only: URL syntax of two typed addresses. */
function sameSite(a: string, b: string): boolean {
  const host = (u: string) => { try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).host.replace(/^www\./i, "").toLowerCase(); } catch { return u.trim().toLowerCase(); } }; // parse-only: URL syntax of two typed addresses, never words
  return host(a) === host(b);
}

/** The website the profile names, or else the Google place's: a candidate, his only when he lists it. */
async function profileOrPlaceWebsite(biz: { id: number; website?: string | null; googlePlaceId?: string | null }): Promise<string> {
  const own = (biz.website ?? "").trim();
  if (own) return own;

  const hit = siteCache.get(biz.id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  let site = "";
  try {
    if (biz.googlePlaceId) {
      const d = await _placeDetails(biz.googlePlaceId).catch((e) => optionalRead("the Google profile website", e));
      site = _cleanWebsiteUrl(d?.website);
    }
  } catch (e: any) {
    console.error("[resolveOwnWebsite] failed:", e?.message);
  }

  siteCache.set(biz.id, { at: Date.now(), value: site });
  return site;
}

// ── Writing what we learned back to the profile ─────────────────────────────

