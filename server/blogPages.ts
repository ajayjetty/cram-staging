/**
 * HIS BLOG FOR SEARCH ENGINES AND AI SEARCH (the owner, 10-24, website item 3). Shared code: it names no trade. Every business's published
 * posts (microsites of kind post, published) get:
 *   - on each post page: BlogPosting structured data (headline, the dates it was published and last changed, the account's owner as the
 *     named author, the business as publisher) and links to the blog, his home page, the pages his trade serves (a brokerage: his
 *     available spaces) and, for a post made from one of his records (microsites.dealId), that record's own page;
 *   - /<site>/blog: every published post, newest first, made on the server, with Blog structured data and the same links;
 *   - /<site>/blog/<post>: each post's own address (its /s/<post> address sends visitors there);
 *   - the sitemap: the blog page and each post with the moment it last changed (crawlerFiles.ts).
 * <site> is his site's address (businesses.siteSlug, sitePublic.ts); his home is linked only once it is open (siteOpen, the one rule).
 * The old /p/<business>/blog answers a redirect only while the blog is public (a post is published), and 404 otherwise.
 * Nothing here publishes anything: only posts he already published are shown.
 */
import { and, desc, eq } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { businesses, microsites, users } from "../drizzle/schema";
import { getDb } from "./db";
import { esc, jsonLd } from "./micrositePublic";

export type BlogPost = { id: number; title: string; slug: string; metaDescription: string | null; publishedAt: Date | null; updatedAt: Date | null; dealId: number | null };
type Biz = { id: number; name: string; address: string | null; phone: string | null; email: string | null; ownerName: string | null;
  /** His site's address words (0174). */ slug: string;
  /** His home page is public (sitePublic.ts siteOpen): only then is it linked. */ open: boolean };

async function db() { const d = await getDb(); if (!d) throw new Error("Database not available"); return d; }

/** His published posts, newest first. */
export async function blogPostsOf(businessId: number): Promise<BlogPost[]> {
  return (await (await db()).select({ id: microsites.id, title: microsites.title, slug: microsites.slug, metaDescription: microsites.metaDescription, publishedAt: microsites.publishedAt, updatedAt: microsites.updatedAt, dealId: microsites.dealId })
    .from(microsites).where(and(eq(microsites.businessId, businessId), eq(microsites.status, "published"), eq(microsites.templateType, "post")))
    .orderBy(desc(microsites.publishedAt), desc(microsites.id))) as BlogPost[];
}

/** The business as its pages name it, and the account's owner: the post's named author. */
async function bizOf(businessId: number): Promise<Biz | null> {
  if (!Number.isInteger(businessId) || businessId <= 0) return null;
  const [b] = await (await db()).select({ id: businesses.id, name: businesses.name, address: businesses.address, phone: businesses.phone, email: businesses.email, ownerName: users.name })
    .from(businesses).leftJoin(users, eq(users.id, businesses.userId)).where(eq(businesses.id, businessId)).limit(1);
  if (!b) return null;
  const { siteSlugOf, siteOpen } = await import("./sitePublic");
  return { ...(b as Omit<Biz, "slug" | "open">), slug: await siteSlugOf(businessId), open: await siteOpen(businessId) };
}

// Every address is under his site's address words (s: businesses.siteSlug), never his account number.
export const blogUrl = (base: string, s: string) => `${base}/${s}/blog`;
export const postUrl = (base: string, s: string, post: string) => `${base}/${s}/blog/${post}`;
const home = (base: string, b: Biz) => `${base}/${b.slug}`;
/** The links a page of his blog carries to his home: only once his home is open. */
const homeLink = (base: string, b: Biz) => (b.open ? [{ label: b.name, url: home(base, b) }] : []);
const day = (d: Date | string | null | undefined) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : undefined);

/** The pages his trade serves (his spaces) and, for one of his records, that record's own pages: the trade's hook, none without one. */
async function tradeLinks(base: string, businessId: number, dealId: number | null): Promise<Array<{ label: string; url: string }>> {
  const { moduleForBusiness } = await import("./verticalModule");
  const { moduleById } = await import("./verticals/registry");
  const trade = moduleById(await moduleForBusiness(businessId) as never);
  const site = trade?.sitePages ? (await trade.sitePages(base, businessId)).links : [];
  const own = dealId != null && trade?.dealPageLinks ? await trade.dealPageLinks(base, businessId, dealId) : [];
  return [...own, ...site];
}

const author = (base: string, b: Biz) => (b.ownerName ? { "@type": "Person", "@id": `${home(base, b)}#broker`, name: b.ownerName } : undefined);
const publisher = (base: string, b: Biz) => ({ "@type": "Organization", "@id": `${home(base, b)}#agent`, name: b.name, url: b.open ? home(base, b) : blogUrl(base, b.slug), ...(b.address ? { address: b.address } : {}), ...(b.phone ? { telephone: b.phone } : {}) });

/** One post's BlogPosting, as its own page and the blog page give it. Pure. */
export function blogPosting(base: string, b: Biz, p: BlogPost) {
  const url = postUrl(base, b.slug, p.slug);
  return {
    "@type": "BlogPosting", "@id": `${url}#post`, url, mainEntityOfPage: url, headline: p.title,
    ...(p.metaDescription ? { description: p.metaDescription } : {}),
    ...(p.publishedAt ? { datePublished: iso(p.publishedAt) } : {}), ...(p.updatedAt ? { dateModified: iso(p.updatedAt) } : {}),
    ...(author(base, b) ? { author: author(base, b) } : {}), publisher: publisher(base, b), isPartOf: { "@type": "Blog", "@id": `${blogUrl(base, b.slug)}#blog`, url: blogUrl(base, b.slug) },
  };
}

/**
 * WHAT A PUBLISHED POST'S PAGE CARRIES BESIDE ITS OWN WORDS (item 3): its BlogPosting and a line of links (the blog, his home page, his
 * trade's pages, the record it was made from, the newest other posts), put before the page's end. A page that is no post: unchanged.
 */
export async function withPostExtras(html: string, base: string, site: { id: number; businessId: number; templateType: string | null; slug: string; status: string }): Promise<string> {
  if (site.templateType !== "post" || site.status !== "published") return html;
  const b = await bizOf(site.businessId);
  if (!b) return html;
  const posts = await blogPostsOf(site.businessId);
  const p = posts.find((x) => x.id === site.id);
  if (!p) return html;
  const links = await tradeLinks(base, site.businessId, p.dealId);
  const others = posts.filter((x) => x.id !== p.id).slice(0, 5);
  const trail = [...homeLink(base, b).map((h) => [h.label, h.url]), ["Blog", blogUrl(base, b.slug)], [p.title, postUrl(base, b.slug, p.slug)]];
  const ld = `<script type="application/ld+json">${jsonLd({ "@context": "https://schema.org", "@graph": [blogPosting(base, b, p), { "@type": "BreadcrumbList", itemListElement: trail.map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) }].filter(Boolean) })}</script>`;
  const nav = `<nav aria-label="More from ${esc(b.name)}" style="max-width:860px;margin:24px auto;padding:0 18px;font-family:system-ui,sans-serif;font-size:14px">
<p>${b.ownerName ? `By ${esc(b.ownerName)}, ${esc(b.name)}. ` : ""}${p.publishedAt ? `Published ${esc(day(p.publishedAt))}` : ""}${p.updatedAt && p.publishedAt && day(p.updatedAt) !== day(p.publishedAt) ? `, updated ${esc(day(p.updatedAt))}` : ""}.</p>
<p><a href="${esc(blogUrl(base, b.slug))}">All posts</a>${[...homeLink(base, b), ...links].map((l) => ` · <a href="${esc(l.url)}">${esc(l.label)}</a>`).join("")}</p>
${others.length ? `<p>More posts:</p><ul>${others.map((x) => `<li><a href="${esc(postUrl(base, b.slug, x.slug))}">${esc(x.title)}</a>${x.publishedAt ? ` (${esc(day(x.publishedAt))})` : ""}</li>`).join("")}</ul>` : ""}
</nav>`;
  const at = html.lastIndexOf("</body>");
  return at < 0 ? `${html}${ld}${nav}` : `${html.slice(0, at)}${ld}\n${nav}\n${html.slice(at)}`;
}

/** The blog page: every published post, newest first, made on the server. */
export async function renderBlogIndex(base: string, b: Biz, posts: BlogPost[]): Promise<string> {
  const url = blogUrl(base, b.slug);
  const links = await tradeLinks(base, b.id, null);
  const last = posts.reduce<Date | null>((m, p) => { const t = p.updatedAt ?? p.publishedAt; return t && (!m || new Date(t) > m) ? new Date(t) : m; }, null);
  const title = `Blog | ${b.name}`;
  const description = `${posts.length} ${posts.length === 1 ? "post" : "posts"} from ${b.name}${b.ownerName ? `, by ${b.ownerName}` : ""}, as of ${day(last)}.`;
  const graph = [
    { "@type": "Blog", "@id": `${url}#blog`, url, name: title, description, publisher: publisher(base, b), ...(author(base, b) ? { author: author(base, b) } : {}), ...(last ? { dateModified: last.toISOString() } : {}),
      blogPost: posts.map((p) => blogPosting(base, b, p)) },
    { "@type": "BreadcrumbList", itemListElement: [...homeLink(base, b).map((h) => [h.label, h.url]), ["Blog", url]].map(([name, item], i) => ({ "@type": "ListItem", position: i + 1, name, item })) },
  ];
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<link rel="canonical" href="${esc(url)}" />
<meta property="og:title" content="${esc(title)}" /><meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="website" /><meta property="og:url" content="${esc(url)}" />
<script type="application/ld+json">${jsonLd({ "@context": "https://schema.org", "@graph": graph })}</script>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:0 auto;padding:24px 18px;color:#14161a;line-height:1.5}a{color:#1f4f8b}nav,footer{font-size:14px;color:#5d636e}h1{font-size:28px;margin:12px 0 4px}.post{border-bottom:1px solid #e7e4df;padding:12px 0}</style>
</head><body>
<nav>${b.open ? `<a href="${esc(home(base, b))}">${esc(b.name)}</a>` : esc(b.name)}${links.map((l) => ` · <a href="${esc(l.url)}">${esc(l.label)}</a>`).join("")}</nav>
<h1>Blog</h1>
<p>${esc(description)}</p>
${posts.map((p) => `<div class="post"><a href="${esc(postUrl(base, b.slug, p.slug))}"><strong>${esc(p.title)}</strong></a><br />${p.publishedAt ? esc(day(p.publishedAt)) : ""}${b.ownerName ? ` · ${esc(b.ownerName)}` : ""}${p.metaDescription ? `<br />${esc(p.metaDescription)}` : ""}</div>`).join("\n")}
<footer><hr /><p><strong>${esc(b.name)}</strong>${b.address ? `<br />${esc(b.address)}` : ""}${b.phone ? `<br />${esc(b.phone)}` : ""}${b.email ? `<br /><a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : ""}</p></footer>
</body></html>`;
}

/** The blog page's address and the moment it last changed, and each post's, for the sitemap; none with no published post. */
export async function blogEntries(base: string, businessId: number): Promise<Array<{ loc: string; lastmod: string }>> {
  const posts = await blogPostsOf(businessId);
  if (!posts.length) return [];
  const at = (p: BlogPost) => new Date(p.updatedAt ?? p.publishedAt ?? 0).toISOString();
  const s = await (await import("./sitePublic")).siteSlugOf(businessId);
  return [{ loc: blogUrl(base, s), lastmod: posts.map(at).sort().reverse()[0] }, ...posts.map((p) => ({ loc: postUrl(base, s, p.slug), lastmod: at(p) }))];
}

/** A published post's own address, by its business and its slug: for its /s/ address, which sends visitors here. */
export async function postUrlOf(base: string, businessId: number, post: string): Promise<string> {
  return postUrl(base, await (await import("./sitePublic")).siteSlugOf(businessId), post);
}

const notFound = (res: Response) => res.status(404).type("html").send("<!doctype html><meta charset='utf-8'><meta name='robots' content='noindex'><title>Not found</title><body style='font-family:system-ui;padding:3rem'>This page isn't available.</body>");

export function registerBlogRoutes(app: Express): void {
  const baseOf = (req: Request) => `${req.protocol}://${req.get("host")}`;
  /** His site's address (or one it had before) to his business; anything else is not his blog: the next route answers it. */
  const siteOf = async (slug: string) => (await (await import("./sitePublic")).businessOfSlug(slug));
  app.get("/:site/blog", async (req: Request, res: Response, next) => {
    try {
      const f = await siteOf(String(req.params.site));
      if (!f) return next();
      const b = await bizOf(f.id);
      const posts = b ? await blogPostsOf(b.id) : [];
      if (!b || !posts.length) return notFound(res);
      if (f.moved) { res.redirect(301, blogUrl(baseOf(req), f.slug)); return; }
      res.status(200).set("Cache-Control", "no-store").type("html").send(await renderBlogIndex(baseOf(req), b, posts));
    } catch (e) { console.error("[blog] index:", (e as Error)?.message); res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>"); }
  });
  // One post at its own address: the page his /s/<post> address showed, with its canonical here.
  app.get("/:site/blog/:post", async (req: Request, res: Response, next) => {
    try {
      const f = await siteOf(String(req.params.site));
      if (!f) return next();
      const { getPublishedMicrositeBySlug } = await import("./db");
      const site = await getPublishedMicrositeBySlug(String(req.params.post));
      if (!site || site.businessId !== f.id || site.templateType !== "post") return notFound(res);
      if (f.moved) { res.redirect(301, postUrl(baseOf(req), f.slug, site.slug)); return; }
      await (await import("./micrositePublic")).sendPublishedPage(req, res, site, postUrl(baseOf(req), f.slug, site.slug));
    } catch (e) { console.error("[blog] post:", (e as Error)?.message); res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>"); }
  });
  // THE OLD ADDRESS: a redirect only while his blog is public (a post published); otherwise 404, naming nothing.
  app.get("/p/:businessId/blog", async (req: Request, res: Response) => {
    try {
      const b = await bizOf(Number(req.params.businessId));
      if (!b || !(await blogPostsOf(b.id)).length) return notFound(res);
      res.redirect(301, blogUrl(baseOf(req), b.slug));
    } catch (e) { console.error("[blog] old address:", (e as Error)?.message); res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>"); }
  });
}
