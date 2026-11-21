/**
 * The business's own website, read whole (the Settings button "Add what my website says",
 * 09-30; the website builder reads the same crawl).
 *
 * Before this the reader took the front page and at most six pages picked by words in their
 * addresses, raw HTML only, 10,000 characters in all. A site that draws its pages with scripts
 * read as one page; the rest of a plain site was never seen.
 *
 * Now: the pages are FOUND first (the sitemap, then the links on every page read, same site
 * only, every address found is counted), the first PAGES_READ read by default (more on ask, no upper bound), fetched a few at a time, and a page whose HTML carries almost no words
 * is opened in the headless browser the PDF renderer already uses, so its scripts run and its
 * words are read. What is kept per page is what "what it knows" wants: the title, the headings,
 * the words, and the structured facts sites carry for search engines (JSON-LD: hours, phone,
 * address, social links). Every page read is kept whole; the read is bounded only in time, and says how many pages it found.
 *
 * Cost: nothing here calls a model. The crawl is kept on the business (siteBuilder.ts, the
 * store) for a week; a button press inside the week reuses it. A site that blocks readers at the
 * edge (a 403 to everyone) is reported as blocked, never worked around.
 */
import { fetchPage, stripHtml } from "./businessAssets";
import { getBusinessById, updateBusiness } from "./db";
import { isPublicHttpUrl } from "./publicUrl";
import { optionalRead, backgroundWriteFailed } from "./notRead";
import { crawlOf, crawlWrite, type SiteReadColumns } from "./siteReads";

type CrawlHolder = { id: number } & SiteReadColumns;

/** The week's read of their website, kept on the business (siteReads.ts: its values typed, its pages in siteContent). */
export function readCrawl(biz: SiteReadColumns): SiteCrawl | null {
  return crawlOf(biz);
}

export async function saveCrawl(biz: CrawlHolder, crawl: SiteCrawl): Promise<void> {
  // The site's store is read AGAIN, now: a crawl takes up to a minute, and a website edit, a
  // publish or added photos saved meanwhile sit in the same store. Writing back the copy read
  // before the crawl began silently undid them (found by review of the merge, 10-01).
  // A failed read throws and nothing is written: the stale copy is never written back over his edits.
  const fresh = (await getBusinessById(biz.id)) as CrawlHolder | null | undefined;
  const from = fresh ?? biz;
  await updateBusiness(biz.id, crawlWrite(crawl, from.siteContent));
}

export type CrawledPage = { url: string; title: string; text: string; rendered?: boolean };
export type SiteCrawl = {
  at: string;
  /** The address read, as normalised. */
  site: string;
  pages: CrawledPage[];
  /** Facts from the pages' structured data, one line each. */
  structured: string[];
  /** The site answered every read with a refusal (403/401): it blocks readers. */
  blocked?: boolean;
  /** How many pages were opened in the browser because their HTML had no words. */
  rendered: number;
  /** How many distinct pages of the site were found (sitemaps and links), read or not. */
  found?: number;
};

/** Pages read when no number is asked for; a caller may ask for more, with no upper bound. */
export const PAGES_READ = 30;
/** Fewer words than this in a page's HTML means the page is drawn by scripts. */
export const THIN_PAGE = 300;
export const CRAWL_MS = 60_000;
/** Pages read under one top-level section before the others get their turn. */
export const SECTION_SHARE = 6;
export const CRAWL_REUSE_MS = 7 * 24 * 60 * 60 * 1000;

/** Addresses that are not pages: files, and the machine endpoints of a site's software. Its words are never read for what a page holds. */
// parse-only: file extensions and CMS/app machine endpoints in a URL path
const SKIP_PATH = /(?:^|\/)(?:wp-admin|wp-json|wp-login\.php|xmlrpc\.php|feed|rss|login|log-in|signin|sign-in|signup|sign-up|cart|checkout|my-account|page\/\d+)(?:\/|$)|\.(?:pdf|jpe?g|png|gif|svg|webp|avif|mp4|mov|zip|css|js|xml|txt|ico|woff2?)$/i;

// parse-only: hostname www prefix
const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, "");

/** The address in one spelling: same site, no fragment, no query, no trailing slash; null when it is not a page of this site. */
export function normalizePageUrl(base: string, href: string): string | null {
  let b: URL; let u: URL;
  try { b = new URL(base); u = new URL(href, base); } catch { return null; }
  // parse-only: URL scheme
  if (!/^https?:$/.test(u.protocol) || host(u) !== host(b)) return null;
  u.hash = ""; u.search = "";
  // parse-only: trailing slash in a URL path
  let path = u.pathname.replace(/\/+$/, "") || "/";
  // parse-only: file extensions and machine endpoints in a URL path
  if (SKIP_PATH.test(path)) return null;
  return `${u.protocol}//${u.host}${path}`;
}

/** Earlier is better: the front page, then the shallow pages. The words in an address are never read for what a page holds (rule 14, 10-16). */
export function rankPage(url: string): number {
  let path = "/";
  try { path = new URL(url).pathname.toLowerCase(); } catch { /* ranked last */ }
  if (path === "/" || path === "") return 0;
  return path.split("/").filter(Boolean).length;
}

/** The addresses in a sitemap or a sitemap index; an index's children are named so the caller can read them. */
export function readSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  // parse-only: sitemap XML
  const locs = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)).map((m) => m[1].trim());
  // parse-only: sitemap XML
  const isIndex = /<sitemapindex/i.test(xml);
  return isIndex ? { pages: [], sitemaps: locs } : { pages: locs, sitemaps: [] };
}

/** The sitemap addresses robots.txt names. */
export function sitemapsInRobots(robots: string): string[] {
  // parse-only: robots.txt syntax
  return Array.from(robots.matchAll(/^\s*sitemap:\s*(\S+)\s*$/gim)).map((m) => m[1]);
}

const attr = (tag: string, name: string): string => {
  // parse-only: an HTML attribute
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i"));
  return m ? m[1] : "";
};
// parse-only: HTML entity decoding
const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ");

/** What a page says about itself: the title, the description, the headings, its links, and the structured facts. */
export function readPageHtml(html: string, pageUrl: string): { title: string; description: string; headings: string[]; links: string[]; structured: string[]; text: string } {
  // parse-only: HTML title tag
  const title = decode(stripHtml(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""));
  // parse-only: HTML meta tags
  const metaTag = Array.from(html.matchAll(/<meta\b[^>]*>/gi)).map((m) => m[0]).find((t) => /name\s*=\s*["']description["']/i.test(t));
  const description = decode(metaTag ? attr(metaTag, "content") : "");
  // parse-only: HTML heading tags
  const headings = Array.from(html.matchAll(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/gi)).map((m) => decode(stripHtml(m[1])).trim()).filter(Boolean);
  // parse-only: HTML href attributes
  const links = Array.from(html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)).map((m) => normalizePageUrl(pageUrl, decode(m[1]))).filter((u): u is string => !!u);
  const structured: string[] = [];
  // parse-only: JSON-LD script tags
  for (const m of Array.from(html.matchAll(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))) {
    try {
      const data = JSON.parse(m[1].trim()) as unknown;
      const items = Array.isArray(data) ? data : (data && typeof data === "object" && Array.isArray((data as { "@graph"?: unknown })["@graph"])) ? (data as { "@graph": unknown[] })["@graph"] : [data];
      for (const it of items) structured.push(...factsFromLd(it));
    } catch { /* not JSON: skipped */ }
  }
  const text = stripHtml(html);
  return { title, description, headings, links: Array.from(new Set(links)), structured, text };
}

/** The lines worth keeping from one JSON-LD object. */
export function factsFromLd(item: unknown): string[] {
  if (!item || typeof item !== "object") return [];
  const o = item as Record<string, unknown>;
  const type = Array.isArray(o["@type"]) ? String(o["@type"][0]) : String(o["@type"] ?? "");
  // parse-only: schema.org type names in JSON-LD
  if (!type || /^(WebSite|WebPage|BreadcrumbList|ImageObject|SearchAction|ListItem)$/i.test(type)) return [];
  const out: string[] = [];
  const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const name = str(o.name);
  if (name) out.push(`${type}: ${name}`);
  if (str(o.description)) out.push(`Description: ${str(o.description)}`);
  if (str(o.telephone)) out.push(`Phone: ${str(o.telephone)}`);
  if (str(o.email)) out.push(`Email: ${str(o.email)}`);
  const a = o.address as Record<string, unknown> | string | undefined;
  if (typeof a === "string") out.push(`Address: ${a}`);
  else if (a && typeof a === "object") {
    const parts = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode].map(str).filter(Boolean);
    if (parts.length) out.push(`Address: ${parts.join(", ")}`);
  }
  const hours = o.openingHours ?? o.openingHoursSpecification;
  if (typeof hours === "string") out.push(`Hours: ${hours}`);
  else if (Array.isArray(hours)) {
    const lines = hours.map((h) => (typeof h === "string" ? h : h && typeof h === "object"
      ? `${[].concat((h as { dayOfWeek?: never }).dayOfWeek ?? []).map((d) => String(d).split("/").pop()).join(", ")} ${str((h as { opens?: unknown }).opens)}–${str((h as { closes?: unknown }).closes)}`.trim()
      : "")).filter(Boolean);
    if (lines.length) out.push(`Hours: ${lines.join("; ")}`);
  }
  if (Array.isArray(o.sameAs) && o.sameAs.length) out.push(`Profiles: ${o.sameAs.map(str).filter(Boolean).join(", ")}`);
  if (str(o.priceRange)) out.push(`Price range: ${str(o.priceRange)}`);
  if (str(o.areaServed)) out.push(`Area served: ${str(o.areaServed)}`);
  return out;
}

export type CrawlDeps = {
  fetch: (url: string) => Promise<string>;
  /** Text of the page after its scripts ran, or null when no browser is available. */
  render?: (url: string) => Promise<string | null>;
  now?: () => number;
};

/**
 * Read the site. Pure over its dependencies: the fetcher and the renderer are passed in, so the
 * whole thing is tested with a fake site.
 */
export async function crawlSite(website: string, deps: CrawlDeps, opts: { pages?: number } = {}): Promise<SiteCrawl> {
  const toRead = Math.max(1, Math.floor(Number(opts.pages) || PAGES_READ));
  const now = deps.now ?? Date.now;
  const started = now();
  const raw = website.trim();
  // parse-only: URL scheme
  const front = normalizePageUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`, "/");
  const crawl: SiteCrawl = { at: new Date().toISOString(), site: front ?? raw, pages: [], structured: [], rendered: 0 };
  if (!front) return crawl;
  const origin = new URL(front).origin;

  // 1. Find the pages: the sitemap(s), then the front page's links, then each page's as it is read.
  const queue: string[] = [front];
  const seen = new Set<string>([front]);
  const enqueue = (u: string | null) => { if (u && !seen.has(u)) { seen.add(u); queue.push(u); } };
  const sitemapUrls = new Set<string>([`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`]);
  // The site's own files, read over the web: optional by design, a miss is logged and the crawl goes on.
  const robots = await deps.fetch(`${origin}/robots.txt`).catch((e) => optionalRead(`${origin}/robots.txt`, e));
  // A sitemap is read only from the site's own host: robots.txt and a sitemap index are the
  // site's own words, and could name any address at all.
  const sameSite = (u: string) => { try { return host(new URL(u)) === host(new URL(front)); } catch { return false; } };
  for (const s of robots ? sitemapsInRobots(robots) : []) if (sameSite(s)) sitemapUrls.add(s);
  for (const s of Array.from(sitemapUrls)) {
    if (now() - started > CRAWL_MS / 3) break;
    const xml = await deps.fetch(s).catch((e) => optionalRead(`the sitemap ${s}`, e));
    if (!xml) continue;
    const { pages, sitemaps } = readSitemap(xml);
    for (const child of sitemaps.filter(sameSite)) sitemapUrls.add(child);
    for (const p of pages) enqueue(normalizePageUrl(front, p));
  }
  queue.sort((a, b) => rankPage(a) - rankPage(b));

  // 2. Read them, a few at a time, best first; a page's own links join the queue.
  let refusals = 0; let answered = 0;
  const read = async (url: string): Promise<void> => {
    const html = await deps.fetch(url).catch((e) => optionalRead(`the page ${url}`, e));
    if (!html) { refusals++; return; }
    answered++;
    const page = readPageHtml(html, url);
    for (const l of page.links) enqueue(l);
    crawl.structured.push(...page.structured);
    let text = page.text;
    let rendered = false;
    if (text.length < THIN_PAGE && deps.render && now() - started < CRAWL_MS) {
      const drawn = await deps.render(url).catch((e) => optionalRead(`the drawn page ${url}`, e));
      // parse-only: collapses whitespace
      if (drawn && drawn.length > text.length) { text = drawn.replace(/\s+/g, " ").trim(); rendered = true; crawl.rendered++; }
    }
    const head = [page.title, page.description, ...page.headings].filter(Boolean).join(" · ");
    crawl.pages.push({ url, title: page.title, text: `${head ? `${head}\n` : ""}${text}`, ...(rendered ? { rendered } : {}) });
  };
  // A section that has had its share waits: 30 office pages under /agents/offices/... must
  // not crowd out /about, /services and /contact (seen on a big brokerage's site, 09-30).
  const readInSection = new Map<string, number>();
  const sectionOf = (u: string) => { try { return new URL(u).pathname.split("/").filter(Boolean)[0] ?? ""; } catch { return ""; } };
  const rankNow = (u: string) => rankPage(u) + ((readInSection.get(sectionOf(u)) ?? 0) >= SECTION_SHARE ? 50 : 0);
  while (queue.length && crawl.pages.length < toRead && now() - started < CRAWL_MS) {
    queue.sort((a, b) => rankNow(a) - rankNow(b));
    const batch = queue.splice(0, Math.min(4, toRead - crawl.pages.length));
    for (const u of batch) readInSection.set(sectionOf(u), (readInSection.get(sectionOf(u)) ?? 0) + 1);
    await Promise.all(batch.map(read));
  }
  crawl.pages.sort((a, b) => rankPage(a.url) - rankPage(b.url));
  crawl.structured = Array.from(new Set(crawl.structured));
  crawl.found = seen.size;
  if (crawl.pages.length < seen.size) console.warn(`[siteCrawl] ${front}: read ${crawl.pages.length} of ${seen.size} pages found`);
  if (!answered && refusals) crawl.blocked = true;
  return crawl;
}

/** The crawl as text for a model: how many pages were read of those found, the structured facts, then each page under its address, whole. */
export function crawlText(crawl: SiteCrawl | null | undefined): string {
  if (!crawl?.pages.length) return "";
  const parts: string[] = [];
  if (crawl.found && crawl.found > crawl.pages.length) parts.push(`PAGES READ: ${crawl.pages.length} of the ${crawl.found} pages found on the site.`);
  if (crawl.structured.length) parts.push(`STRUCTURED FACTS THE SITE PUBLISHES:\n${crawl.structured.join("\n")}`);
  for (const p of crawl.pages) parts.push(`[${p.url}]\n${p.text}`);
  return parts.join("\n\n");
}

/** A crawl is reused for a week, for the same address. */
export function crawlIsFresh(crawl: SiteCrawl | null | undefined, website: string, now = Date.now()): boolean {
  if (!crawl?.at || !crawl.pages.length) return false;
  // parse-only: URL scheme
  const want = normalizePageUrl(/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`, "/");
  return crawl.site === want && now - Date.parse(crawl.at) < CRAWL_REUSE_MS;
}

// ── The live dependencies ────────────────────────────────────────────────────────────────

/** The fetcher the rest of the product uses (8 s, HTML only, capped). */
export const liveFetch = (url: string) => fetchPage(url);

/**
 * A page opened in the headless browser the PDF renderer uses, its scripts run, its words read.
 * One browser per crawl; null when the browser is off or missing (the crawl then keeps the HTML).
 */
export function makeRenderer(): { render: (url: string) => Promise<string | null>; close: () => Promise<void> } {
  let browser: { newPage: () => Promise<{ goto: (u: string, o: unknown) => Promise<unknown>; evaluate: (f: unknown) => Promise<unknown>; close: () => Promise<void> }>; close: () => Promise<void> } | null = null;
  let failed = false;
  const open = async () => {
    if (browser || failed) return browser;
    try {
      const puppeteer = (await import("puppeteer")).default as unknown as { launch: (o: unknown) => Promise<typeof browser> };
      browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
        ...(process.env.PUPPETEER_EXECUTABLE_PATH ? { executablePath: process.env.PUPPETEER_EXECUTABLE_PATH } : {}),
      });
    } catch (e: unknown) {
      failed = true;
      console.warn(`[siteCrawl] no browser for script-drawn pages: ${e instanceof Error ? e.message : String(e)}`);
    }
    return browser;
  };
  return {
    render: async (url) => {
      // The browser runs the page's own scripts inside our container: only a public address.
      if (!(await isPublicHttpUrl(url))) return null;
      const b = await open();
      if (!b) return null;
      const page = await b.newPage();
      try {
        await page.goto(url, { waitUntil: "networkidle2", timeout: 15_000 });
        const text = await page.evaluate("document.body ? document.body.innerText : ''");
        return typeof text === "string" ? text : null;
      } catch (e) { optionalRead("a page drawn in the browser", e); return null; } finally { await page.close().catch((e) => backgroundWriteFailed("closing the crawl page", e)); }
    },
    close: async () => { await browser?.close().catch((e) => backgroundWriteFailed("closing the crawl browser", e)); browser = null; },
  };
}

/** The crawl with the live fetcher and browser; the browser is closed however it ends. */
export async function crawlSiteLive(website: string, opts: { pages?: number } = {}): Promise<SiteCrawl> {
  if (!website.trim()) return { at: new Date().toISOString(), site: "", pages: [], structured: [], rendered: 0 };
  const r = makeRenderer();
  try {
    return await crawlSite(website, { fetch: liveFetch, render: r.render }, opts);
  } finally {
    await r.close();
  }
}
