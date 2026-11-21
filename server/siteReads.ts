/**
 * WHAT WAS READ TO WRITE HIS WEBSITE, TYPED WHERE IT IS A VALUE (0045; the owner's rule 14).
 *
 * Two reads are kept on the business. The website's sources (siteSources.ts: his own website's words, what the public web
 * says, his social links and photos) and his site read whole (siteCrawl.ts: its pages). The raw reads themselves stay in
 * siteContent as documents, handed to the writer whole and never read for a value: the sources' text, public text and
 * cited sources, and the crawl's pages and structured lines. Every value code reads out of them is its own column of the
 * business (the website contract, entities/horizontal/website.ts): when each read was made and the address read, the reads
 * that failed, the photos copied and the social links found, whether his site refused the read, how many pages were drawn
 * by script. Pure.
 */
import type { SiteCrawl } from "./siteCrawl";
import type { SiteSources, SourceRead, SourceSocialKey } from "./siteSources";

/** The business's columns these reads are kept in. */
export type SiteReadColumns = {
  siteContent?: unknown;
  siteCrawledAt?: Date | string | null; siteCrawlAddress?: string | null; siteCrawlBlocked?: boolean | null; siteCrawlRendered?: number | null;
  siteSourcesAt?: Date | string | null; siteSourcesAddress?: string | null; siteSourcesFailed?: string[] | null; siteSourcePhotos?: string[] | null;
  sourceInstagram?: string | null; sourceFacebook?: string | null; sourceLinkedin?: string | null; sourceX?: string | null;
  sourceYoutube?: string | null; sourceTiktok?: string | null; sourceYelp?: string | null;
};

/** Each social network's column. */
const SOCIAL_COLUMN: Record<SourceSocialKey, keyof SiteReadColumns> = {
  instagram: "sourceInstagram", facebook: "sourceFacebook", linkedin: "sourceLinkedin", x: "sourceX",
  youtube: "sourceYoutube", tiktok: "sourceTiktok", yelp: "sourceYelp",
};

/** The documents kept in siteContent (the raw reads), as kept. */
type Docs = {
  sources?: { text?: string; publicText?: string; publicSources?: Array<{ title: string; url: string }> } | null;
  crawl?: { pages?: SiteCrawl["pages"]; structured?: string[] } | null;
};
const docsOf = (biz: SiteReadColumns): Docs => (biz.siteContent && typeof biz.siteContent === "object" ? biz.siteContent as Docs : {});
const iso = (v: Date | string | null | undefined): string | null => (v ? new Date(v).toISOString() : null);

/** THE WEBSITE'S SOURCES ON FILE: its values from their columns, its raw reads from siteContent; null when never gathered. */
export function sourcesOf(biz: SiteReadColumns): SiteSources | null {
  const at = iso(biz.siteSourcesAt);
  if (!at) return null;
  const doc = docsOf(biz).sources ?? {};
  const social = Object.fromEntries((Object.entries(SOCIAL_COLUMN) as Array<[SourceSocialKey, keyof SiteReadColumns]>)
    .map(([k, col]) => [k, biz[col]] as const).filter(([, v]) => typeof v === "string" && v)) as Partial<Record<SourceSocialKey, string>>;
  return {
    at,
    ...(biz.siteSourcesAddress ? { site: biz.siteSourcesAddress } : {}),
    ...(doc.text ? { text: doc.text } : {}),
    ...(doc.publicText ? { publicText: doc.publicText } : {}),
    ...(doc.publicSources?.length ? { publicSources: doc.publicSources } : {}),
    ...(Object.keys(social).length ? { social } : {}),
    ...(biz.siteSourcePhotos?.length ? { photos: biz.siteSourcePhotos } : {}),
    ...(biz.siteSourcesFailed?.length ? { failed: biz.siteSourcesFailed as SourceRead[] } : {}),
  };
}

/** What a write of the sources sets: each value in its column, and the raw reads as siteContent's sources document. */
export function sourcesWrite(s: SiteSources, siteContent: unknown): Record<string, unknown> {
  const kept = siteContent && typeof siteContent === "object" ? siteContent as Record<string, unknown> : {};
  return {
    siteSourcesAt: new Date(s.at), siteSourcesAddress: s.site ?? null,
    siteSourcesFailed: s.failed?.length ? s.failed : null, siteSourcePhotos: s.photos?.length ? s.photos : null,
    ...Object.fromEntries((Object.entries(SOCIAL_COLUMN) as Array<[SourceSocialKey, string]>).map(([k, col]) => [col, s.social?.[k] ?? null])),
    siteContent: { ...kept, sources: { text: s.text, publicText: s.publicText, publicSources: s.publicSources } },
  };
}

/** HIS SITE READ WHOLE, ON FILE: its values from their columns, its pages from siteContent; null when never read. */
export function crawlOf(biz: SiteReadColumns): SiteCrawl | null {
  const at = iso(biz.siteCrawledAt);
  if (!at) return null;
  const doc = docsOf(biz).crawl ?? {};
  return {
    at, site: biz.siteCrawlAddress ?? "", pages: doc.pages ?? [], structured: doc.structured ?? [],
    ...(biz.siteCrawlBlocked ? { blocked: true } : {}), rendered: biz.siteCrawlRendered ?? 0,
  };
}

/** What a write of the crawl sets: each value in its column, and its pages as siteContent's crawl document. */
export function crawlWrite(c: SiteCrawl, siteContent: unknown): Record<string, unknown> {
  const kept = siteContent && typeof siteContent === "object" ? siteContent as Record<string, unknown> : {};
  return {
    siteCrawledAt: new Date(c.at), siteCrawlAddress: c.site, siteCrawlBlocked: !!c.blocked, siteCrawlRendered: c.rendered,
    siteContent: { ...kept, crawl: { pages: c.pages, structured: c.structured } },
  };
}
