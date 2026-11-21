/**
 * Website intelligence, free, no API key.
 *
 * Fetches a business's website and extracts:
 *  1. AI-readiness signals (schema.org, meta, sitemap, …) → free GEO baseline.
 *  2. A factual text sample → an AI summary that enriches the business context
 *     every agent uses (so the "website" field is actually USED, not just stored).
 *
 * Best-effort: sites that block bots / render only via JS degrade gracefully.
 */
import { invokeLLM } from "./_core/llm";
import { ENV } from "./_core/env";
import { modelFor } from "./_core/models";
import { extractJsonObject } from "./businessContext";
import { crawlIsFresh, crawlSiteLive, crawlText, readCrawl, saveCrawl, type SiteCrawl } from "./siteCrawl";
import type { SiteReadColumns } from "./siteReads";

export type WebsiteSignals = {
  url: string;
  reachable: boolean;
  status?: number;
  title?: string;
  metaDescription?: string;
  hasSchemaOrg: boolean;
  schemaTypes: string[];
  hasOpenGraph: boolean;
  hasSitemap: boolean;
  /**
   * Does the site answer questions in a form an AI engine can quote?
   *
   * Either FAQPage structured data, or a page/section that plainly reads as an FAQ. We check
   * this so the report stops recommending "add an FAQ" to businesses that already have one -
   * advice a site can disprove at a glance is worse than no advice.
   */
  hasFaq: boolean;
  headingCount: number;
  textSample: string;
  error?: string;
};

function normalizeUrl(u: string): string {
  let s = (u || "").trim();
  if (!s) return "";
  if (!/^https?:\/\//i.test(s)) s = "https://" + s; // parse-only: a URL's scheme
  return s;
}

async function fetchText(url: string, timeoutMs = 10000): Promise<{ ok: boolean; status?: number; body?: string; error?: string }> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "CramBot/1.0 (+https://example.com)" },
      redirect: "follow",
    });
    clearTimeout(timer);
    const body = await resp.text();
    return { ok: resp.ok, status: resp.status, body };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function stripTags(html: string): string {
  return html
    // Remove HTML comments FIRST, a browser never renders them, but commented-out
    // markup (e.g. an old "Temporarily Closed / shelter-in-place" popup left in the
    // source) would otherwise leak its text into the scrape and pollute enrichment.
    .replace(/<!--[\s\S]*?-->/g, " ") // parse-only: HTML syntax
    // Also drop <noscript> (alternate content not shown when JS runs).
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ") // parse-only: HTML syntax
    .replace(/<script[\s\S]*?<\/script>/gi, " ") // parse-only: HTML syntax
    .replace(/<style[\s\S]*?<\/style>/gi, " ") // parse-only: HTML syntax
    .replace(/<[^>]+>/g, " ") // parse-only: HTML syntax
    .replace(/&[a-z]+;/gi, " ") // parse-only: HTML entity
    .replace(/\s+/g, " ") // parse-only: whitespace tidy
    .trim();
}

/** Fetch + parse a website into free, structured AI-readiness signals. */
export async function analyzeWebsite(rawUrl: string): Promise<WebsiteSignals> {
  const url = normalizeUrl(rawUrl);
  const base: WebsiteSignals = {
    url, reachable: false, hasSchemaOrg: false, schemaTypes: [], hasOpenGraph: false, hasSitemap: false, hasFaq: false, headingCount: 0, textSample: "",
  };
  if (!url) return { ...base, error: "No URL" };

  const page = await fetchText(url);
  if (!page.ok || !page.body) return { ...base, status: page.status, error: page.error ?? `HTTP ${page.status}` };
  const html = page.body;
  base.reachable = true;
  base.status = page.status;

  base.title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim(); // parse-only: HTML syntax
  const meta =
    html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']+)["']/i) || // parse-only: HTML syntax
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']description["']/i); // parse-only: HTML syntax
  base.metaDescription = meta?.[1]?.trim();

  // schema.org JSON-LD types
  const types = new Set<string>();
  for (const m of Array.from(html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))) { // parse-only: HTML syntax
    try {
      const collect = (o: unknown) => {
        if (o && typeof o === "object") {
          const t = (o as Record<string, unknown>)["@type"];
          if (t) (Array.isArray(t) ? t : [t]).forEach((x) => types.add(String(x)));
          Object.values(o as Record<string, unknown>).forEach(collect);
        }
      };
      collect(JSON.parse(m[1].trim()));
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  base.hasSchemaOrg = types.size > 0;
  base.schemaTypes = Array.from(types);
  base.hasOpenGraph = /<meta[^>]+property=["']og:/i.test(html); // parse-only: HTML syntax
  // Only the site's own structured data says it has an FAQ: an FAQPage it marked up for
  // engines. Links and headings are not read for the word "faq" (10-05, no hardcoding), so the
  // advice built on this speaks of marked-up questions, which is what it checked.
  base.hasFaq = types.has("FAQPage");
  base.headingCount = (html.match(/<h[1-3][\s>]/gi) || []).length; // parse-only: HTML syntax
  base.textSample = stripTags(html);

  try {
    const r = await fetchText(new URL("/sitemap.xml", url).toString(), 5000);
    base.hasSitemap = r.ok;
  } catch {
    base.hasSitemap = false;
  }
  return base;
}

/** Free GEO/SEO readiness score (0-100) from real on-page signals. */
export function seoReadiness(signals: WebsiteSignals): { score: number; checks: { label: string; pass: boolean }[] } {
  const weighted = [
    { label: "Website reachable", pass: signals.reachable, weight: 20 },
    { label: "Page title", pass: !!signals.title, weight: 10 },
    { label: "Meta description", pass: !!signals.metaDescription, weight: 15 },
    { label: "Schema.org structured data", pass: signals.hasSchemaOrg, weight: 25 },
    { label: "Open Graph tags", pass: signals.hasOpenGraph, weight: 10 },
    { label: "Sitemap.xml", pass: signals.hasSitemap, weight: 10 },
    { label: "Headings / readable content", pass: signals.headingCount >= 2, weight: 10 },
  ];
  const score = weighted.reduce((s, c) => s + (c.pass ? c.weight : 0), 0);
  return { score, checks: weighted.map(({ label, pass }) => ({ label, pass })) };
}

/**
 * Compose an enriched business DESCRIPTION on command, grounded ONLY in the
 * owner's real sources (their website + uploaded documents + the profile fields
 * they entered). STRICTLY no hallucination, it must not invent services, hours,
 * prices, certifications, or tone. Returns the proposed description (the caller
 * shows it in the editable field for the owner to review + save, never silent).
 */
/**
 * What the website says that "What it knows" does not yet (the Settings button, 09-30).
 *
 * The button used to read a sample of the front page, have a model write 3 to 6 sentences
 * from it, and REPLACE the owner's text with them: the rest of the site never read, and
 * what the owner had typed squeezed out. Now the whole site is read (readOwnSite: the
 * front page and the pages behind it most likely to carry the facts, the same reader the
 * website builder uses), and the model is asked for FACTS NOT ALREADY IN the owner's text,
 * one line each, each naming the page it came from. The owner's text is never rewritten;
 * the screen adds the lines under it. Nothing paid beyond the one model call: the public
 * web search the website builder also runs is not run here.
 *
 * The website ONLY. The first version also fed the uploaded documents in, and on Summit,
 * with a site that read as empty, every "fact from your website" was the other party's
 * reply out of a negotiation paper (a deposit, a start date): those terms belong on the
 * record they are about, not in the business's notes, and the button says website. A site
 * that reads as empty is said so, never papered over.
 */
export type WebsiteAddition = { fact: string; from: string };

export type WebsiteRead = {
  additions: WebsiteAddition[]; pagesRead: number; usedWebsite: boolean;
  /** How many pages of the site were found, read or not; more are read on ask (`pages`). */
  pagesFound: number;
  /** The read came from the week's cache rather than a fresh crawl. */
  fromCache: boolean; crawledAt: string | null;
  /** The site refused every read (it blocks automated readers). */
  blocked: boolean;
  /** The model's answer could not be read: not the same as nothing new on the site. */
  readFailed?: boolean;
};

/**
 * Cost: the site is crawled at most once a week per business, and only on the button; the one
 * model call runs on the small model. Nothing here runs on its own.
 */
export async function websiteAdditions(input: {
  biz: { id: number; name?: string | null; website?: string | null } & SiteReadColumns;
  existingText?: string | null;
  /** Read the site again inside the week (the owner insists). The address changing does it by itself. */
  force?: boolean;
  /** How many pages to read when the site is read fresh: he asked for more. No upper bound. */
  pages?: number;
}): Promise<WebsiteRead> {
  const site = (input.biz.website ?? "").trim();
  let crawl: SiteCrawl | null = site ? readCrawl(input.biz) : null;
  let fromCache = true;
  if (site && (input.force || input.pages || !crawlIsFresh(crawl, site))) {
    crawl = await crawlSiteLive(site, { pages: input.pages });
    fromCache = false;
    if (crawl.pages.length) await saveCrawl(input.biz, crawl).catch((e: unknown) => console.warn(`[website] crawl not kept: ${e instanceof Error ? e.message : String(e)}`));
    console.log(`[website] biz ${input.biz.id}: read ${crawl.pages.length} pages of ${crawl.site}, ${crawl.rendered} drawn by script${crawl.blocked ? ", blocked" : ""}`);
  }
  const siteText = crawlText(crawl);
  const pagesRead = crawl?.pages.length ?? 0;
  const pagesFound = Math.max(crawl?.found ?? 0, pagesRead);
  const usedWebsite = siteText.length > 60;
  const crawledAt = crawl?.at ?? null;
  const blocked = !!crawl?.blocked;
  if (!usedWebsite) return { additions: [], pagesRead, pagesFound, usedWebsite, fromCache, crawledAt, blocked };

  const have = (input.existingText ?? "").trim();
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      {
        role: "system",
        content:
          "You compare a business's own website with the notes its owner already keeps, and list the facts on the website that the notes do not have yet. " +
          "STRICT RULES: only facts stated on the pages given; never infer, never invent, never guess the type of business. Skip anything already in the notes, even if worded differently. " +
          "Skip temporary or dated things (a closure, a sale ending, an event that has passed), marketing adjectives, and boilerplate (cookie notices, copyright). " +
          "Each fact is one plain sentence a new hire would want on day one: what they do, who for, where, since when, the people, the services, prices, areas served, languages, how to reach them. " +
          "Answer with JSON only: {\"additions\":[{\"fact\":\"...\",\"from\":\"<the page address the fact was on>\"}]}. List every one. If nothing is new, {\"additions\":[]}.",
      },
      {
        role: "user",
        content:
          `BUSINESS: ${input.biz.name ?? ""}\n\nWHAT THE OWNER'S NOTES ALREADY SAY:\n${have || "(nothing yet)"}\n\n` +
          `THEIR WEBSITE, page by page (each page starts with its address in brackets):\n${siteText}\n\n` +
          "List the facts the notes do not have yet.",
      },
    ],
    response_format: { type: "json_object" },
    // A summarising job over a big input: the small model does it for cents (the owner, 09-30).
    model: modelFor.websiteRead(),
  } as never);
  const msg = resp.choices[0]?.message as { content?: string } | undefined;
  const parsed = extractJsonObject(msg?.content ?? "");
  if (!parsed || !Array.isArray((parsed as { additions?: unknown }).additions)) {
    console.warn(`[website] biz ${input.biz.id}: the read of ${crawl?.site ?? site} came back unreadable`);
    return { additions: [], pagesRead, pagesFound, usedWebsite, fromCache, crawledAt, blocked, readFailed: true };
  }
  const raw = Array.isArray((parsed as { additions?: unknown } | null)?.additions) ? ((parsed as { additions: unknown[] }).additions) : [];
  const additions = raw
    .map((a) => {
      const o = (a && typeof a === "object" ? a : {}) as { fact?: unknown; from?: unknown };
      return { fact: String(o.fact ?? "").replace(/\s+/g, " ").trim(), from: String(o.from ?? "").trim() }; // parse-only: whitespace tidy
    })
    .filter((a) => a.fact.length > 8);
  return { additions, pagesRead, pagesFound, usedWebsite, fromCache, crawledAt, blocked };
}

