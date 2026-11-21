/**
 * The crawler files for OUR hosted pages, catalog row 41 ("llms.txt + clean structured data
 * so crawlers parse the site").
 *
 * WHY. Every business's microsites (/s/:slug) and Live Page (/p/:id) are server-rendered
 * HTML with JSON-LD, meta and OG tags, and until this file, nothing told a crawler they
 * existed. We served no sitemap.xml, no robots.txt, no llms.txt; the only `sitemap` code in
 * the repo READS the owner's own site for the website audit. A page nobody can discover is
 * not "found on Google"; this is the discovery half of row 41.
 *
 * WHAT. Three site-wide files, built from rows we already hold:
 *  - /robots.txt  , allow everything public, keep the iframe embed out of the index, point
 *                    at the sitemap;
 *  - /sitemap.xml , every published microsite and every Live Page that has at least one
 *                    block (an empty board is not worth a crawl);
 *  - /llms.txt    , the llmstxt.org convention: a plain-text index for AI crawlers, one
 *                    section per business with its pages.
 *
 * ⚠️ Nothing here is invented: every URL is a row, every description is the business's own
 * profile text, trimmed. Rebuilt at most every ten minutes.
 */
import { readStore } from "./siteBuilder";
import type { Express, Request, Response } from "express";
import { ENV } from "./_core/env";
import { getAllBusinesses, getAllPublishedMicrosites } from "./db";
import { liveBlockCounts } from "./livePage";

export const CRAWLER_CACHE_MS = 10 * 60 * 1000;

export type SitemapEntry = { loc: string; lastmod?: string | null };

export type LlmsBusiness = {
  id: number;
  name: string;
  description?: string | null;
  address?: string | null;
  livePageUrl?: string | null;
  pages: Array<{ title: string; url: string }>;
};

// parse-only: XML escaping
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** The public origin every URL is built on, trailing slash stripped once, here. */
export function publicBase(): string {
  // parse-only: trailing slashes on a URL
  return (ENV.appUrl || "").replace(/\/+$/, "");
}

const isoDay = (d: Date | string | null | undefined): string | null => {
  if (!d) return null;
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString().slice(0, 10);
};

/** Pure: the sitemap document. Exported for tests. */
export function buildSitemap(entries: SitemapEntry[]): string {
  const body = entries
    .map((e) => `  <url><loc>${xmlEsc(e.loc)}</loc>${e.lastmod ? `<lastmod>${xmlEsc(e.lastmod)}</lastmod>` : ""}</url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

/** Pure: robots.txt. The embed is a chrome-light copy of the Live Page, one indexable version is enough. */
export function buildRobots(base: string): string {
  return ["User-agent: *", "Allow: /", "Disallow: /embed/", "Disallow: /api/", "", `Sitemap: ${base}/sitemap.xml`, ""].join("\n");
}

/** Pure: llms.txt, a section per business, its own words only. Exported for tests. */
export function buildLlmsTxt(businesses: LlmsBusiness[], base: string): string {
  const lines: string[] = [
    "# Cram, hosted pages for local businesses",
    "",
    `> Public pages hosted at ${base}. Each business section lists its landing pages and, where it has one, its live page of current offers and announcements. Sitemap: ${base}/sitemap.xml`,
    "",
  ];
  for (const b of businesses) {
    if (!b.pages.length && !b.livePageUrl) continue;
    lines.push(`## ${b.name}`);
    // parse-only: collapses whitespace
    const desc = (b.description ?? "").replace(/\s+/g, " ").trim();
    if (desc) lines.push(desc);
    if (b.address) lines.push(`Address: ${b.address}`);
    if (b.livePageUrl) lines.push(`- [Latest news and offers](${b.livePageUrl})`);
    for (const p of b.pages) lines.push(`- [${p.title}](${p.url})`);
    lines.push("");
  }
  return lines.join("\n");
}

/** Everything the three files need, from the DB, in one pass. Exported so the readiness step reuses it. */
export async function collectCrawlerInput(): Promise<{ entries: SitemapEntry[]; businesses: LlmsBusiness[] }> {
  const base = publicBase();
  const [bizRows, pages, blockCounts] = await Promise.all([getAllBusinesses(), getAllPublishedMicrosites(), liveBlockCounts()]);
  const pagesByBiz = new Map<number, typeof pages>();
  for (const p of pages) (pagesByBiz.get(p.businessId) ?? pagesByBiz.set(p.businessId, []).get(p.businessId)!).push(p);

  const entries: SitemapEntry[] = [];
  const businesses: LlmsBusiness[] = [];
  const { siteOpenOf, siteSlugOf } = await import("./sitePublic");
  for (const b of bizRows as Array<{ id: number; name: string; description?: string | null; knowledgeBase?: string | null; address?: string | null; siteContent?: unknown; siteLive?: unknown; sitePublishedAt?: Date | null; updatedAt?: Date | null }>) {
    const own = pagesByBiz.get(b.id) ?? [];
    const blocks = blockCounts.get(b.id) ?? 0;
    // His home (the website the app hosts for him, and his Live Page) at his site's address, only once it is public: the one rule
    // (sitePublic.ts siteOpenOf; the owner 10-25: nothing is public until he says yes).
    const livePageUrl = siteOpenOf(b, blocks) ? `${base}/${await siteSlugOf(b.id)}` : null;
    if (livePageUrl) entries.push({ loc: livePageUrl, lastmod: isoDay(b.updatedAt) });
    // The pages his trade serves on his site (a brokerage's listings, website item 1), each with the moment it last changed.
    const { moduleForBusiness } = await import("./verticalModule");
    const { moduleById } = await import("./verticals/registry");
    const trade = moduleById(await moduleForBusiness(b.id) as never);
    if (trade?.sitePages) entries.push(...(await trade.sitePages(base, b.id)).entries);
    // His blog page and each post with the moment it last changed (blogPages.ts, item 3); every other page by its day, as before.
    const blog = await (await import("./blogPages")).blogEntries(base, b.id);
    const isPost = new Set(blog.map((e) => e.loc));
    entries.push(...blog);
    // A published post is at its blog address (in blog above); every other page at /s/<slug>.
    const postSlugs = new Set((await (await import("./blogPages")).blogPostsOf(b.id)).map((p) => p.slug));
    for (const p of own) if (!postSlugs.has(p.slug) && !isPost.has(`${base}/s/${p.slug}`)) entries.push({ loc: `${base}/s/${p.slug}`, lastmod: isoDay(p.updatedAt ?? p.publishedAt) });
    businesses.push({
      id: b.id, name: b.name, description: b.description ?? null, address: b.address ?? null,
      livePageUrl, pages: await Promise.all(own.map(async (p) => ({ title: p.title, url: postSlugs.has(p.slug) ? await (await import("./blogPages")).postUrlOf(base, b.id, p.slug) : `${base}/s/${p.slug}` }))),
    });
  }
  return { entries, businesses };
}

let cache: { at: number; sitemap: string; llms: string } | null = null;

async function files(): Promise<{ sitemap: string; llms: string }> {
  if (cache && Date.now() - cache.at < CRAWLER_CACHE_MS) return cache;
  const { entries, businesses } = await collectCrawlerInput();
  cache = { at: Date.now(), sitemap: buildSitemap(entries), llms: buildLlmsTxt(businesses, publicBase()) };
  return cache;
}

/** Drop the cache, a new page should appear in the sitemap on the next request, not in ten minutes. */
export function invalidateCrawlerFiles(): void { cache = null; }

export function registerCrawlerRoutes(app: Express) {
  app.get("/robots.txt", (_req: Request, res: Response) => {
    res.type("text/plain").send(buildRobots(publicBase()));
  });
  app.get("/sitemap.xml", async (_req: Request, res: Response) => {
    try { res.type("application/xml").send((await files()).sitemap); }
    catch (e: unknown) { console.error("[crawler] sitemap:", (e as Error)?.message); res.status(500).type("text/plain").send("sitemap unavailable"); }
  });
  app.get("/llms.txt", async (_req: Request, res: Response) => {
    try { res.type("text/plain; charset=utf-8").send((await files()).llms); }
    catch (e: unknown) { console.error("[crawler] llms.txt:", (e as Error)?.message); res.status(500).type("text/plain").send("llms.txt unavailable"); }
  });
}
