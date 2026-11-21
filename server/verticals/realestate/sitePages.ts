/**
 * HIS LISTINGS ON HIS SITE (the owner, 10-24, website item 1). His own listing deals only (deals of kind listing_lease or listing_sale,
 * never a market listing read from another broker's report), each shown only after his yes (deals.onSiteAt, 0164), served as HTML made
 * on the server (no script is needed to read any of it), each with its own title, description, canonical address and structured data.
 *
 *   /<site>/spaces                             every space of his on his site, by town, with links to each town and each space
 *   /<site>/spaces/<town>                       one town: his spaces there, links to each, to the other towns and to his posts
 *   /<site>/space/<address words>               one space: its facts as stored, the asking only when he switched it on
 * <site> is his site's address (businesses.siteSlug, sitePublic.ts). The old /p/<business>/... addresses answer a redirect to these
 * only while the page is public, and 404 otherwise. His home is linked only once it is open (sitePublic.ts siteOpen, the one rule).
 *
 * ONE RULE FOR WHAT IS ON THE SITE (ON_SITE): his yes is on it, and the deal is still in play: not won or lost (outcome none), not
 * archived, not deleted, not off market (offMarketOn: an off-market listing never reaches the public), its space not gone. A space that
 * leaves answers 410 (gone) with a link to his spaces now; one never shown answers 404.
 *
 * Figures and facts come from the records only (the deal's typed columns, its building's address); a fact not on file is not printed.
 * No coordinates: neither deals nor properties keep any, so no geo is given (a geocode needs his yes and a source). The name, address
 * and phone are his business's own (businesses), the ones his Google profile is matched to; the broker named is the account's owner.
 */
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { businesses, deals, microsites, properties, users } from "../../../drizzle/schema";
import { getDb } from "../../db";
import { ENV } from "../../_core/env";
import { suiteSaid } from "./deals";
import { blogUrl, postUrl } from "../../blogPages";

const LISTING_KINDS = ["listing_lease", "listing_sale"];

/** The one rule: his yes is on it and the deal is still in play. SQL, read by every page and by the sitemap. */
export const ON_SITE: SQL = and(
  // deal-open-ok: the website's own rule for a listing shown on it (IMPACT-2.8 10.2.4), not whether a deal is open
  isNotNull(deals.onSiteAt), inArray(deals.kind, LISTING_KINDS), isNull(deals.outcome), isNull(deals.archivedAt),
  isNull(deals.deletedAt), isNull(deals.offMarketOn), isNull(deals.spaceGoneOn),
) as SQL;

/** Why a listing deal cannot be on his site now, in his words; null when it can. Read by the op that puts it there. Pure. */
export function notForSite(d: { kind?: string | null; outcome?: string | null; archivedAt?: unknown; deletedAt?: unknown; offMarketOn?: unknown; spaceGoneOn?: unknown }): string | null {
  // parse-only: membership in a typed list (the deal's kind)
  if (!LISTING_KINDS.includes(String(d.kind ?? ""))) return "only a listing of his own goes on his site (a lease or sale listing)";
  if (d.outcome) return `it is ${d.outcome === "won" ? "leased or sold" : "closed"}`;
  if (d.archivedAt || d.deletedAt) return "it is off his book"; // rule4-ok: a test of either off-the-book mark, as ON_SITE tests both
  if (d.offMarketOn) return "it is marked off market, and an off-market listing never goes on a public page";
  if (d.spaceGoneOn) return "its space is gone";
  return null;
}

// parse-only: a URL's words from a stored name (letters and digits kept, the rest one hyphen)
export const slugOf = (s: string | null | undefined): string => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
// parse-only: HTML escaping of stored text
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (v: unknown) => JSON.stringify(v).split("<").join("\\u003c");
const day = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
const isoDay = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : undefined);
const sf = (n: number | null | undefined) => (n ? `${Math.round(n).toLocaleString("en-US")} SF` : "");

export type SiteListing = Record<string, unknown> & {
  id: number; kind: string; title: string; suite: string | null; spaceSf: number | null; availableOn: string | null; showRentOnSite: boolean;
  onSiteAt: Date; updatedAt: Date; address: string; city: string | null; state: string | null; postalCode: string | null; buildingName: string | null;
};
type Biz = { id: number; name: string; address: string | null; phone: string | null; email: string | null; keywordAreas: string[] | null; userId: number; brokerName: string | null;
  /** His site's address words (0174). */ slug: string;
  /** His home page is public (sitePublic.ts siteOpen): only then is it linked. */ open: boolean;
  /** Every space his site has had (everOnSite): the words of each space's address are made against these, so they never change. */ ever: Words[] };

async function db() { const d = await getDb(); if (!d) throw new Error("Database not available"); return d; }

/** His business as the pages name it (name, address, phone as on file) and the broker the pages name: the account's owner. */
export async function bizOf(businessId: number): Promise<Biz | null> {
  if (!Number.isInteger(businessId) || businessId <= 0) return null;
  const [b] = await (await db()).select({ id: businesses.id, name: businesses.name, address: businesses.address, phone: businesses.phone, email: businesses.email,
    keywordAreas: businesses.keywordAreas, userId: businesses.userId, brokerName: users.name })
    .from(businesses).leftJoin(users, eq(users.id, businesses.userId)).where(eq(businesses.id, businessId)).limit(1);
  if (!b) return null;
  const { siteSlugOf, siteOpen } = await import("../../sitePublic");
  return { ...(b as Omit<Biz, "slug" | "open" | "ever">), slug: await siteSlugOf(businessId), open: await siteOpen(businessId), ever: await everOnSite(businessId) };
}

/** His listings on his site now (ON_SITE), each with its building's address; one by #id when given. */
export async function siteListings(businessId: number, dealId?: number): Promise<SiteListing[]> {
  const rows = await (await db()).select({ deal: deals, address: properties.address, city: properties.city, state: properties.state, postalCode: properties.postalCode, buildingName: properties.name })
    .from(deals).innerJoin(properties, and(eq(properties.id, deals.propertyId), eq(properties.businessId, deals.businessId)))
    .where(and(eq(deals.businessId, businessId), ON_SITE, dealId != null ? eq(deals.id, dealId) : undefined))
    .orderBy(asc(properties.city), asc(properties.address), asc(deals.suite));
  return rows.map((r) => ({ ...(r.deal as unknown as SiteListing), address: r.address, city: r.city, state: r.state, postalCode: r.postalCode, buildingName: r.buildingName }));
}

/** Every listing his yes ever put on his site (on it now or not): a space that left answers 410 (gone), one never shown 404. */
export async function everOnSite(businessId: number): Promise<SiteListing[]> {
  const rows = await (await db()).select({ deal: deals, address: properties.address, city: properties.city, state: properties.state, postalCode: properties.postalCode, buildingName: properties.name })
    .from(deals).innerJoin(properties, and(eq(properties.id, deals.propertyId), eq(properties.businessId, deals.businessId)))
    .where(and(eq(deals.businessId, businessId), isNotNull(deals.onSiteAt), inArray(deals.kind, LISTING_KINDS)));
  return rows.map((r) => ({ ...(r.deal as unknown as SiteListing), address: r.address, city: r.city, state: r.state, postalCode: r.postalCode, buildingName: r.buildingName }));
}

/** His published posts, newest first, for the links between pages. */
async function postsOf(businessId: number): Promise<Array<{ title: string; slug: string; publishedAt: Date | null }>> {
  return (await (await db()).select({ title: microsites.title, slug: microsites.slug, publishedAt: microsites.publishedAt }).from(microsites)
    .where(and(eq(microsites.businessId, businessId), eq(microsites.status, "published"), eq(microsites.templateType, "post")))
    .orderBy(desc(microsites.publishedAt)).limit(6)) as Array<{ title: string; slug: string; publishedAt: Date | null }>;
}

// ── Words and addresses ─────────────────────────────────────────────────────────────────────────────────────────

// Every address is under his site's address words (s: businesses.siteSlug), never his account number.
export const homeUrl = (base: string, s: string) => `${base}/${s}`;
export const spacesUrl = (base: string, s: string) => `${base}/${s}/spaces`;
export const townUrl = (base: string, s: string, town: string) => `${base}/${s}/spaces/${slugOf(town)}`;
type Words = Pick<SiteListing, "id" | "address" | "suite" | "city"> & { kind?: string | null };
const addressWords = (l: Words) => slugOf([l.address, suiteSaid(l.suite), l.city].filter(Boolean).join(" "));
/**
 * A SPACE'S ADDRESS WORDS, no number in them: its address, suite and town; where another space his site has had makes the same words,
 * "for lease" or "for sale" is added, and where that is the same too, its place among those (-2, -3, by the order they were listed).
 * `ever`: every space his site has had (everOnSite), so a space's words never change while it is shown. Pure.
 */
export function spaceWords(l: Words, ever: Words[]): string {
  const all = ever.some((x) => x.id === l.id) ? ever : [...ever, l];
  const base = addressWords(l);
  const same = all.filter((x) => addressWords(x) === base);
  if (same.length <= 1) return base;
  const kindWord = (x: Words) => (x.kind === "listing_sale" ? "for-sale" : "for-lease");
  const sameKind = same.filter((x) => kindWord(x) === kindWord(l)).sort((a, b) => a.id - b.id);
  const n = sameKind.findIndex((x) => x.id === l.id);
  return `${base}-${kindWord(l)}${n > 0 ? `-${n + 1}` : ""}`;
}
export const listingUrl = (base: string, s: string, l: Words, ever: Words[]) => `${base}/${s}/space/${spaceWords(l, ever)}`;
/** The same addresses by his business's #id, for callers outside the pages (a post's link, the deal's own links, the sitemap). */
export async function spaceUrlFor(base: string, businessId: number, l: Words): Promise<string> {
  const { siteSlugOf } = await import("../../sitePublic");
  return listingUrl(base, await siteSlugOf(businessId), l, await everOnSite(businessId));
}
export async function spacesUrlFor(base: string, businessId: number): Promise<string> { return spacesUrl(base, await (await import("../../sitePublic")).siteSlugOf(businessId)); }
export async function townUrlFor(base: string, businessId: number, town: string): Promise<string> { return townUrl(base, await (await import("../../sitePublic")).siteSlugOf(businessId), town); }

const leaseOrSale = (l: SiteListing) => (l.kind === "listing_sale" ? "for sale" : "for lease");
const useOf = (l: SiteListing) => String((l as { spaceType?: string | null }).spaceType ?? "").trim();
const where = (l: SiteListing) => [l.address, suiteSaid(l.suite), [l.city, l.state].filter(Boolean).join(", ")].filter(Boolean).join(", ");
/** "3,200 SF industrial for lease": the figures first, only what is on file; a space with no size or kind on file is "For lease". */
const headline = (l: SiteListing) => { const h = [sf(l.spaceSf), useOf(l), leaseOrSale(l)].filter(Boolean).join(" "); return h.charAt(0).toUpperCase() + h.slice(1); };
/** "for lease", "for sale" or "for lease and sale", as the spaces listed are. */
const kindsOf = (ls: SiteListing[]) => Array.from(new Set(ls.map(leaseOrSale))).sort().join(" and ").split("for lease and for sale").join("for lease and sale");

async function factsOf(l: SiteListing): Promise<{ asking: string; specs: string[] }> {
  const { listingFacts } = await import("./entities");
  const { LEASE_BASIS_WORDS } = await import("./entities/vocabularies");
  const { askingFigure } = await import("./generate");
  const { dealSpecs, specLines } = await import("./listingSpecs");
  const a = listingFacts(l).facts.asking as Parameters<typeof askingFigure>[0];
  return { asking: l.showRentOnSite ? askingFigure(a, LEASE_BASIS_WORDS as Record<string, string>) || "Contact for rate" : "Contact for rate", specs: specLines(dealSpecs(l)) };
}

// ── Structured data ─────────────────────────────────────────────────────────────────────────────────────────────

function agentNode(base: string, b: Biz, rating: { average: number; count: number } | null) {
  return {
    // His home is named as his page only once it is open (sitePublic.ts); until then his spaces are.
    "@type": "RealEstateAgent", "@id": `${homeUrl(base, b.slug)}#agent`, name: b.name, url: b.open ? homeUrl(base, b.slug) : spacesUrl(base, b.slug),
    ...(b.address ? { address: b.address } : {}), ...(b.phone ? { telephone: b.phone } : {}), ...(b.email ? { email: b.email } : {}),
    ...(b.keywordAreas?.length ? { areaServed: b.keywordAreas.map((a) => ({ "@type": "Place", name: a })) } : {}),
    ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.average, reviewCount: rating.count, bestRating: 5 } } : {}),
    ...(b.brokerName ? { employee: { "@id": `${homeUrl(base, b.slug)}#broker` } } : {}),
  };
}
const brokerNode = (base: string, b: Biz) => (b.brokerName ? { "@type": "Person", "@id": `${homeUrl(base, b.slug)}#broker`, name: b.brokerName, worksFor: { "@id": `${homeUrl(base, b.slug)}#agent` } } : null);
const crumbs = (items: Array<[string, string]>) => ({ "@type": "BreadcrumbList", itemListElement: items.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) });
const place = (l: SiteListing) => ({
  "@type": "Place", name: where(l),
  address: { "@type": "PostalAddress", streetAddress: [l.address, suiteSaid(l.suite)].filter(Boolean).join(", "), ...(l.city ? { addressLocality: l.city } : {}), ...(l.state ? { addressRegion: l.state } : {}), ...(l.postalCode ? { postalCode: l.postalCode } : {}), addressCountry: "US" },
});

async function ratingOf(businessId: number): Promise<{ average: number; count: number } | null> {
  const { ratingAcross } = await import("../../siteBuilder");
  const { getReviewsByBusinessId, getBusinessById } = await import("../../db");
  const r = ratingAcross((await getBusinessById(businessId)) as never, (await getReviewsByBusinessId(businessId)) as never);
  return r ? { average: r.average, count: r.count } : null;
}

// ── The pages ───────────────────────────────────────────────────────────────────────────────────────────────────

function page(o: { title: string; description: string; canonical: string; graph: unknown[]; body: string; b: Biz; base: string; modified?: Date | null }): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}" />
<link rel="canonical" href="${esc(o.canonical)}" />
<meta property="og:title" content="${esc(o.title)}" /><meta property="og:description" content="${esc(o.description)}" />
<meta property="og:type" content="website" /><meta property="og:url" content="${esc(o.canonical)}" />
${o.modified ? `<meta property="article:modified_time" content="${esc(new Date(o.modified).toISOString())}" />` : ""}
<script type="application/ld+json">${jsonLd({ "@context": "https://schema.org", "@graph": o.graph.filter(Boolean) })}</script>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:24px 18px;color:#14161a;line-height:1.5}a{color:#1f4f8b}nav,footer{font-size:14px;color:#5d636e}h1{font-size:28px;margin:12px 0 4px}ul.facts{padding-left:18px}.card{border:1px solid #e7e4df;border-radius:10px;padding:12px 14px;margin:10px 0}</style>
</head><body>
<nav>${o.b.open ? `<a href="${esc(homeUrl(o.base, o.b.slug))}">${esc(o.b.name)}</a>` : `${esc(o.b.name)}`} · <a href="${esc(spacesUrl(o.base, o.b.slug))}">Available spaces</a></nav>
${o.body}
<footer><hr /><p><strong>${esc(o.b.name)}</strong>${o.b.address ? `<br />${esc(o.b.address)}` : ""}${o.b.phone ? `<br />${esc(o.b.phone)}` : ""}${o.b.email ? `<br /><a href="mailto:${esc(o.b.email)}">${esc(o.b.email)}</a>` : ""}</p></footer>
</body></html>`;
}

const listingCard = (base: string, b: Biz, l: SiteListing, asking: string) =>
  `<div class="card"><a href="${esc(listingUrl(base, b.slug, l, b.ever))}"><strong>${esc(where(l))}</strong></a><br />${esc(headline(l))}${asking ? ` · ${esc(asking)}` : ""}${l.availableOn ? ` · Available ${esc(day(l.availableOn))}` : ""}</div>`;

const postLinks = (base: string, posts: Array<{ title: string; slug: string; publishedAt: Date | null }>, s: string) =>
  posts.length ? `<h2>From the blog</h2><ul>${posts.map((p) => `<li><a href="${esc(postUrl(base, s, p.slug))}">${esc(p.title)}</a>${p.publishedAt ? ` (${esc(day(p.publishedAt))})` : ""}</li>`).join("")}</ul><p><a href="${esc(blogUrl(base, s))}">All posts</a></p>` : "";

/** One space's page. */
export async function renderListingPage(base: string, b: Biz, l: SiteListing, all: SiteListing[]): Promise<string> {
  const { asking, specs } = await factsOf(l);
  const url = listingUrl(base, b.slug, l, b.ever);
  const title = `${where(l)}: ${headline(l).charAt(0).toLowerCase()}${headline(l).slice(1)} | ${b.name}`;
  const description = `${headline(l)} at ${where(l)}. ${asking}.${l.availableOn ? ` Available ${day(l.availableOn)}.` : ""} Listed by ${b.brokerName ?? b.name}.`;
  const sameTown = all.filter((x) => x.id !== l.id && x.city && x.city === l.city);
  const rating = await ratingOf(b.id);
  const listing = {
    "@type": "RealEstateListing", "@id": `${url}#listing`, url, name: `${where(l)}: ${headline(l)}`, description,
    datePosted: isoDay(l.onSiteAt), dateModified: new Date(l.updatedAt).toISOString(),
    ...(b.brokerName ? { author: { "@id": `${homeUrl(base, b.slug)}#broker` } } : {}), provider: { "@id": `${homeUrl(base, b.slug)}#agent` },
    about: { ...place(l), ...(l.spaceSf ? { additionalProperty: [{ "@type": "PropertyValue", name: "Size", value: l.spaceSf, unitText: "SF" }] } : {}) },
    offers: {
      "@type": "Offer", businessFunction: l.kind === "listing_sale" ? "http://purl.org/goodrelations/v1#Sell" : "http://purl.org/goodrelations/v1#LeaseOut",
      ...(l.availableOn ? { availabilityStarts: isoDay(l.availableOn) } : {}), offeredBy: { "@id": `${homeUrl(base, b.slug)}#agent` },
    },
  };
  const body = `
<p><a href="${esc(spacesUrl(base, b.slug))}">Available spaces</a>${l.city ? ` › <a href="${esc(townUrl(base, b.slug, l.city))}">${esc(l.city)}</a>` : ""}</p>
<h1>${esc(where(l))}</h1>
<p><strong>${esc(headline(l))}</strong> · ${esc(asking)}</p>
<ul class="facts">
${l.spaceSf ? `<li>Size: ${esc(sf(l.spaceSf))}</li>` : ""}
${l.availableOn ? `<li>Available: ${esc(day(l.availableOn))}</li>` : ""}
${specs.map((s) => `<li>${esc(s)}</li>`).join("\n")}
${l.buildingName ? `<li>Building: ${esc(l.buildingName)}</li>` : ""}
</ul>
<p>Listed by ${esc(b.brokerName ?? b.name)}${b.brokerName ? `, ${esc(b.name)}` : ""}. Facts as of ${esc(day(l.updatedAt))}.${b.phone ? ` Call ${esc(b.phone)}.` : ""}</p>
${sameTown.length ? `<h2>More spaces in ${esc(l.city)}</h2>${(await Promise.all(sameTown.map(async (x) => listingCard(base, b, x, (await factsOf(x)).asking)))).join("")}` : ""}
${postLinks(base, await postsOf(b.id), b.slug)}`;
  const trail: Array<[string, string]> = [...(b.open ? [[b.name, homeUrl(base, b.slug)] as [string, string]] : []), ["Available spaces", spacesUrl(base, b.slug)], ...(l.city ? [[l.city, townUrl(base, b.slug, l.city)] as [string, string]] : []), [where(l), url]];
  return page({ title, description, canonical: url, graph: [agentNode(base, b, rating), brokerNode(base, b), listing, crumbs(trail)], body, b, base, modified: l.updatedAt });
}

/** One town's page, or every town's (town null). */
export async function renderSpacesPage(base: string, b: Biz, all: SiteListing[], town: string | null): Promise<string> {
  const here = town ? all.filter((l) => l.city === town) : all;
  const towns = Array.from(new Set(all.map((l) => l.city).filter((c): c is string => !!c)));
  const url = town ? townUrl(base, b.slug, town) : spacesUrl(base, b.slug);
  const lastChange = here.reduce<Date | null>((m, l) => (!m || new Date(l.updatedAt) > m ? new Date(l.updatedAt) : m), null);
  const count = `${here.length} ${here.length === 1 ? "space" : "spaces"}`;
  const title = town ? `${count} ${kindsOf(here)} in ${town} | ${b.name}` : `Available commercial spaces: ${count} ${kindsOf(here)} | ${b.name}`;
  const description = town
    ? `${count} listed by ${b.brokerName ?? b.name} in ${town}, as of ${day(lastChange)}.`
    : `${count} listed by ${b.brokerName ?? b.name}${towns.length ? ` in ${towns.join(", ")}` : ""}, as of ${day(lastChange)}.`;
  const cards = (await Promise.all(here.map(async (l) => listingCard(base, b, l, (await factsOf(l)).asking)))).join("\n");
  const others = towns.filter((t) => t !== town);
  const body = `
${town ? `<p><a href="${esc(spacesUrl(base, b.slug))}">Available spaces</a> › ${esc(town)}</p>` : ""}
<h1>${esc(town ? `Spaces in ${town}` : "Available spaces")}</h1>
<p>${esc(count)} listed by ${esc(b.brokerName ?? b.name)}, as of ${esc(day(lastChange))}.</p>
${cards}
${others.length ? `<h2>${town ? "Other towns" : "By town"}</h2><ul>${others.map((t) => `<li><a href="${esc(townUrl(base, b.slug, t))}">${esc(t)}</a> (${all.filter((l) => l.city === t).length})</li>`).join("")}</ul>` : ""}
${postLinks(base, await postsOf(b.id), b.slug)}`;
  const list = { "@type": "ItemList", "@id": `${url}#list`, numberOfItems: here.length, itemListElement: here.map((l, i) => ({ "@type": "ListItem", position: i + 1, url: listingUrl(base, b.slug, l, b.ever), name: where(l) })) };
  const collection = { "@type": "CollectionPage", "@id": url, url, name: title, description, ...(lastChange ? { dateModified: lastChange.toISOString() } : {}), mainEntity: { "@id": `${url}#list` },
    ...(town ? { about: { "@type": "Place", name: town } } : {}), ...(b.brokerName ? { author: { "@id": `${homeUrl(base, b.slug)}#broker` } } : {}) };
  const trail: Array<[string, string]> = [...(b.open ? [[b.name, homeUrl(base, b.slug)] as [string, string]] : []), ["Available spaces", spacesUrl(base, b.slug)], ...(town ? [[town, url] as [string, string]] : [])];
  return page({ title, description, canonical: url, graph: [agentNode(base, b, await ratingOf(b.id)), brokerNode(base, b), collection, list, crumbs(trail)], body, b, base, modified: lastChange });
}

/** Every address of his site's listing pages with the moment each last changed, for the sitemap. */
export async function siteListingEntries(base: string, businessId: number): Promise<Array<{ loc: string; lastmod: string }>> {
  const all = await siteListings(businessId);
  if (!all.length) return [];
  const { siteSlugOf } = await import("../../sitePublic");
  const s = await siteSlugOf(businessId), ever = await everOnSite(businessId);
  const latest = (ls: SiteListing[]) => ls.reduce((m, l) => (new Date(l.updatedAt) > m ? new Date(l.updatedAt) : m), new Date(0)).toISOString();
  const towns = Array.from(new Set(all.map((l) => l.city).filter((c): c is string => !!c)));
  return [
    { loc: spacesUrl(base, s), lastmod: latest(all) },
    ...towns.map((t) => ({ loc: townUrl(base, s, t), lastmod: latest(all.filter((l) => l.city === t)) })),
    ...all.map((l) => ({ loc: listingUrl(base, s, l, ever), lastmod: new Date(l.updatedAt).toISOString() })),
  ];
}

// ── Telling search engines (IndexNow), only on his setting ──────────────────────────────────────────────────────────

/** The IndexNow request sender: the real one, or a stand-in in a proof. */
let pingSender: (url: string, body: unknown) => Promise<number> = async (url, body) => (await fetch(url, { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) })).status;
export function setPingSenderForProof(f: typeof pingSender): void { pingSender = f; }

/**
 * A CHANGE TO HIS SITE'S LISTING PAGES (shown, taken off, a fact changed, won or gone): the sitemap is read again at once, and, only
 * when his setting searchPingOn is on and the platform's IndexNow key is set, the changed addresses are sent to IndexNow. That request
 * reaches outside (the search engines); it carries page addresses only. A failure is logged and never stops his change.
 */
// parse-only: trailing slashes on a URL
export async function siteChanged(businessId: number, dealIds: number[], base: string = (ENV.appUrl || "").replace(/\/+$/, "")): Promise<{ pinged: number } | { notPinged: string }> {
  (await import("../../crawlerFiles")).invalidateCrawlerFiles();
  const [b] = await (await db()).select({ on: businesses.searchPingOn }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  if (!b?.on) return { notPinged: "his setting is off" };
  const key = String(process.env.INDEXNOW_KEY ?? "").trim();
  if (!key || !base) return { notPinged: "no IndexNow key on this server" };
  const { siteSlugOf } = await import("../../sitePublic");
  const s = await siteSlugOf(businessId), ever = await everOnSite(businessId);
  const rows = ever.filter((l) => dealIds.indexOf(l.id) >= 0); // parse-only: membership in a typed list of ids
  const urls = Array.from(new Set([spacesUrl(base, s), ...rows.flatMap((r) => [listingUrl(base, s, r, ever), ...(r.city ? [townUrl(base, s, r.city)] : [])])]));
  const host = new URL(base).host;
  try {
    const status = await pingSender("https://api.indexnow.org/indexnow", { host, key, keyLocation: `${base}/${key}.txt`, urlList: urls });
    console.log(`[site] biz=${businessId} IndexNow: ${urls.length} addresses sent, answer ${status}`);
    return { pinged: urls.length };
  } catch (e) {
    console.error(`[site] biz=${businessId} IndexNow could not be told: ${(e as Error)?.message ?? e}`);
    return { notPinged: "the request failed" };
  }
}

/** After a write of a deal (dealTrackStore.ts): the site is told only when it is a listing his yes put on his site, or the write put it on or took it off. */
export async function siteChangedIfOnSite(businessId: number, dealId: number, onOrOff: boolean): Promise<void> {
  if (!onOrOff) {
    const [d] = await (await db()).select({ on: deals.onSiteAt }).from(deals).where(and(eq(deals.businessId, businessId), eq(deals.id, dealId))).limit(1);
    if (!d?.on) return;
  }
  await siteChanged(businessId, [dealId]);
}

// ── Routes ────────────────────────────────────────────────────────────────────────────────────────────────────────

const notFound = (res: Response, code: 404 | 410, b?: Biz | null, base?: string) => res.status(code).type("html").send(
  `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>${code === 410 ? "No longer available" : "Not found"}</title><body style="font-family:system-ui;padding:3rem">${code === 410 ? "This space is no longer available." : "This page isn't available."}${b && base ? ` <a href="${esc(spacesUrl(base, b.slug))}">See ${esc(b.name)}'s available spaces</a>.` : ""}</body>`);
const failed = (res: Response, what: string, e: unknown) => { console.error(`[site] ${what}:`, (e as Error)?.message); res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>"); };

/** What one of his site's pages answers: the page, gone (410), or not found (404). The same for his address and the old one. */
type Answer = { html: string; canonical: string } | { code: 404 | 410; b: Biz | null };
async function spacesAnswer(base: string, b: Biz, town: string | null): Promise<Answer> {
  const all = await siteListings(b.id);
  if (!town) return all.length ? { html: await renderSpacesPage(base, b, all, null), canonical: spacesUrl(base, b.slug) } : { code: 404, b: null };
  const t = all.map((l) => l.city).find((c) => c && slugOf(c) === town) ?? null;
  return t ? { html: await renderSpacesPage(base, b, all, t), canonical: townUrl(base, b.slug, t) } : { code: 404, b };
}
async function spaceAnswer(base: string, b: Biz, words: string | null, dealId: number | null): Promise<Answer> {
  const all = await siteListings(b.id);
  const l = all.find((x) => (dealId != null ? x.id === dealId : spaceWords(x, b.ever) === words));
  if (l) return { html: await renderListingPage(base, b, l, all), canonical: listingUrl(base, b.slug, l, b.ever) };
  const was = b.ever.find((x) => (dealId != null ? x.id === dealId : spaceWords(x, b.ever) === words));
  return { code: was ? 410 : 404, b };
}

export function registerSitePageRoutes(app: Express): void {
  const baseOf = (req: Request) => `${req.protocol}://${req.get("host")}`;
  const key = String(process.env.INDEXNOW_KEY ?? "").trim();
  if (key) app.get(`/${key}.txt`, (_req, res) => { res.type("text/plain").send(key); });
  const send = (req: Request, res: Response, a: Answer) => {
    if ("code" in a) return notFound(res, a.code, a.b, baseOf(req));
    // One address for each page: any other way in (the old address, an earlier address of his site) is sent to it.
    if (new URL(a.canonical).pathname !== req.path) { res.redirect(301, a.canonical); return; }
    res.status(200).set("Cache-Control", "no-store").type("html").send(a.html);
  };
  /** His site's address (or one it had before) to his business; anything else is not his site's page: the next route answers it. */
  const siteOf = async (slug: string) => {
    const { businessOfSlug } = await import("../../sitePublic");
    const f = await businessOfSlug(slug);
    return f ? bizOf(f.id) : null;
  };
  app.get("/:site/spaces", async (req, res, next) => {
    try { const b = await siteOf(String(req.params.site)); if (!b) return next(); send(req, res, await spacesAnswer(baseOf(req), b, null)); }
    catch (e) { failed(res, "spaces", e); }
  });
  app.get("/:site/spaces/:town", async (req, res, next) => {
    try { const b = await siteOf(String(req.params.site)); if (!b) return next(); send(req, res, await spacesAnswer(baseOf(req), b, String(req.params.town))); }
    catch (e) { failed(res, "town", e); }
  });
  app.get("/:site/space/:words", async (req, res, next) => {
    try { const b = await siteOf(String(req.params.site)); if (!b) return next(); send(req, res, await spaceAnswer(baseOf(req), b, String(req.params.words), null)); }
    catch (e) { failed(res, "space", e); }
  });
  // THE OLD ADDRESSES (/p/<business>/...): a redirect to the page's own address only while it is public; otherwise 404, with
  // nothing that names the business (its number finds nothing that is not public).
  const old = (find: (base: string, b: Biz, req: Request) => Promise<Answer>) => async (req: Request, res: Response) => {
    try {
      const b = await bizOf(Number(req.params.businessId));
      const a = b ? await find(baseOf(req), b, req) : null;
      if (!a || "code" in a) return notFound(res, 404);
      res.redirect(301, a.canonical);
    } catch (e) { failed(res, "old address", e); }
  };
  app.get("/p/:businessId/spaces", old((base, b) => spacesAnswer(base, b, null)));
  app.get("/p/:businessId/spaces/:town", old((base, b, req) => spacesAnswer(base, b, String(req.params.town))));
  const oldSpace = old((base, b, req) => { const id = Number(req.params.dealId); return Number.isInteger(id) ? spaceAnswer(base, b, null, id) : Promise.resolve({ code: 404 as const, b: null }); });
  app.get("/p/:businessId/space/:dealId", oldSpace);
  app.get("/p/:businessId/space/:dealId/:words", oldSpace);
}
