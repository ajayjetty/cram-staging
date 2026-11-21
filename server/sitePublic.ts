/**
 * HIS SITE, PUBLIC ONLY ON HIS YES, AT A READABLE ADDRESS (the owner, 10-25: "nothing is public until the account owner says yes, and the
 * /p/<account id>/ URLs are replaced with readable ones"). Shared code: it names no trade.
 *
 * THE ONE RULE FOR HIS HOME PAGE (siteOpenOf): it is public once he said yes to it. Kept here alone, so it is changed in one place:
 *   - his website was published (businesses.sitePublishedAt, set by his yes to the draft), or
 *   - a Live Page block is on it (each one is his own words, or crew words held for his yes before it went on; livePage.ts).
 * Until then his home answers 404 to everyone; his draft link (the draft key) still opens his draft for him. His spaces and his blog
 * are public by their own yes (each space, each post) and leave out the link to his home until it is open.
 *
 * HIS ADDRESS (businesses.siteSlug, 0174): /<slug>/, /<slug>/spaces, /<slug>/spaces/<town>, /<slug>/space/<address words>,
 * /<slug>/blog, /<slug>/blog/<post>. Made from the business name (letters and digits, the rest one hyphen), unique across accounts,
 * never a first path word the app uses itself (RESERVED_SLUGS), his to change in Settings; an address it had before answers with a
 * redirect to the current one (sitePriorSlugs). An old /p/<id>/... address answers a redirect to its new address only while that page
 * is public, and 404 otherwise, so an account's number finds nothing that is not public.
 */
import { and, eq, sql } from "drizzle-orm";
import { businesses } from "../drizzle/schema";
import { getDb } from "./db";

/** Every first path word the app answers itself (its screens, its server routes, its files): never a business's address. */
export const RESERVED_SLUGS = ["404", "about", "activity", "admin", "agent-inbox", "api", "app", "appointments", "assets", "assistant", "assistant-old", "audit", "blog", "co-marketing", "cockpit", "contacts", "d", "dashboard", "deals", "deals-old", "deliverables", "design", "design-studio", "embed", "garage", "geo-seo", "help", "home", "inspection", "invite", "j", "join", "library", "library-old", "live", "login", "logout", "loyalty", "manus-storage", "marketer", "mcp", "microsites", "o", "offers", "onboarding", "opportunities", "p", "paid-ads", "pricing", "print", "privacy", "public", "receptionist", "reputation", "resources", "review", "review-requests", "reviews", "s", "settings", "settings-old", "signin", "signup", "social-calendar", "social-media", "space", "spaces", "src", "staff", "static", "super-admin", "support", "support-ops", "task-queue", "team", "terms", "u", "web-assistant", "www"] as const;

// parse-only: the words of an address made from a stored name (letters and digits kept, the rest one hyphen)
export const slugWords = (s: string | null | undefined): string => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");

/** Why these words cannot be his address, in his words; null when they can (the shape only; whether another account has them is the database's). Pure. */
export function slugRefused(slug: string): string | null {
  if (!slug) return "it needs at least one letter or digit";
  if (slugWords(slug) !== slug) return "it can hold only lower case letters, digits and single hyphens";
  if ((RESERVED_SLUGS as readonly string[]).includes(slug)) return "the app uses that address itself"; // parse-only: membership in our own list
  return null;
}

async function db() { const d = await getDb(); if (!d) throw new Error("Database not available"); return d; }

/** Is his home page public now: the one rule. Pure over what it is given. */
export function siteOpenOf(b: { sitePublishedAt?: Date | string | null }, liveBlocks: number): boolean {
  return b.sitePublishedAt != null || liveBlocks > 0;
}

/** The one rule, read for one business: its website's published day and its Live Page's blocks now. */
export async function siteOpen(businessId: number): Promise<boolean> {
  const { getBusinessById } = await import("./db");
  const b = (await getBusinessById(businessId)) as { sitePublishedAt?: Date | null } | undefined;
  if (!b) return false;
  if (b.sitePublishedAt != null) return true;
  const { getLivePage } = await import("./livePage");
  return siteOpenOf(b, (await getLivePage(businessId)).length);
}

/** Words free for an address: the given ones, else with -2, -3, ... (an account's own current or earlier address is free for it). */
export async function freeSlug(words: string, forBusinessId: number | null): Promise<string> {
  const base = slugRefused(words) ? "business" : words;
  // His own words first; then -2, -3, ... ("business" alone is never an address: business-1, business-2, ...).
  for (let n = base === "business" ? 1 : 0; n < 500; n++) {
    const s = n === 0 ? base : base === "business" ? `${base}-${n}` : `${base}-${n + 1}`;
    if (slugRefused(s)) continue;
    const [taken] = await (await db()).select({ id: businesses.id }).from(businesses)
      .where(and(sql`(${businesses.siteSlug} = ${s} OR ${s} = ANY(coalesce(${businesses.sitePriorSlugs}, '{}'::text[])))`, forBusinessId != null ? sql`${businesses.id} <> ${forBusinessId}` : undefined)).limit(1);
    if (!taken) return s;
  }
  throw new Error(`no free address was found for "${words}"`);
}

/**
 * HIS ADDRESS, by his business's #id: the one on file, or, for an account with none yet (made after 0174 ran), one made now from its
 * name and kept through his profile's store. Never his account number.
 */
export async function siteSlugOf(businessId: number): Promise<string> {
  const { getBusinessById } = await import("./db");
  const row = (await getBusinessById(businessId)) as { siteSlug?: string | null; name?: string | null } | undefined;
  if (!row) throw new Error(`no business #${businessId}`);
  const b = { slug: row.siteSlug ?? null, name: row.name ?? null };
  if (b.slug) return b.slug;
  const slug = await freeSlug(slugWords(b.name), businessId);
  const { BUSINESS_STORE } = await import("./entities/horizontal/business");
  const { withBusinessScope } = await import("./tenant");
  const w = await withBusinessScope(businessId, () => BUSINESS_STORE.update(businessId, businessId, { siteSlug: slug } as never, { said: "his site's address, made from the business name", op: "update", domain: true } as never));
  if (!(w as { ok: boolean }).ok) throw new Error((w as { refused?: string }).refused ?? "his site's address could not be kept");
  return slug;
}

/** The business an address names: by its current address, or one it had before (then `moved`: answer with a redirect). */
export async function businessOfSlug(slug: string): Promise<{ id: number; slug: string; moved: boolean } | null> {
  if (slugRefused(slug)) return null;
  const [now] = await (await db()).select({ id: businesses.id, slug: businesses.siteSlug }).from(businesses).where(eq(businesses.siteSlug, slug)).limit(1);
  if (now?.slug) return { id: now.id, slug: now.slug, moved: false };
  const [was] = await (await db()).select({ id: businesses.id, slug: businesses.siteSlug }).from(businesses).where(sql`${slug} = ANY(coalesce(${businesses.sitePriorSlugs}, '{}'::text[]))`).limit(1);
  return was?.slug ? { id: was.id, slug: was.slug, moved: true } : null;
}

/** His site's addresses, from its base and his address. Pure. */
export const siteHomeUrl = (base: string, slug: string) => `${base}/${slug}`;

/** His home page's public address by #id, on this server's public base (for links said to him and put in posts). */
export async function siteHomeUrlOf(businessId: number, base?: string): Promise<string> {
  const { ENV } = await import("./_core/env");
  // parse-only: trailing slashes on a URL
  return siteHomeUrl(base ?? String(ENV.appUrl ?? "").replace(/\/+$/, ""), await siteSlugOf(businessId));
}

/**
 * HIS SITE'S ADDRESS CHANGED, the one way it changes (his Settings, or his words through his profile's site_address op): the words
 * checked (their shape, the app's own words, another account's current or earlier address), the address before kept in sitePriorSlugs
 * so it answers with a redirect, through his profile's store (its line on the record of changes). Returns the new address, or why not.
 */
export async function changeSiteSlug(businessId: number, words: string, said: string): Promise<{ slug: string; before: string } | { refused: string }> {
  const slug = String(words ?? "").trim().toLowerCase();
  const why = slugRefused(slug);
  if (why) return { refused: `Your site's address was not changed: ${why}.` };
  const before = await siteSlugOf(businessId);
  if (slug === before) return { slug, before };
  const free = await freeSlug(slug, businessId);
  if (free !== slug) return { refused: `Your site's address was not changed: another business has /${slug}. /${free} is free.` };
  const b = (await (await import("./db")).getBusinessById(businessId)) as { sitePriorSlugs?: string[] | null } | undefined;
  const prior = Array.from(new Set([...(b?.sitePriorSlugs ?? []).filter((p) => p !== slug), before]));
  const { BUSINESS_STORE } = await import("./entities/horizontal/business");
  const w = await BUSINESS_STORE.update(businessId, businessId, { siteSlug: slug, sitePriorSlugs: prior } as never, { said, op: "site_address" } as never);
  if (!(w as { ok: boolean }).ok) return { refused: `Your site's address was not changed: ${(w as { refused?: string }).refused ?? "it could not be kept"}.` };
  (await import("./crawlerFiles")).invalidateCrawlerFiles();
  return { slug, before };
}
