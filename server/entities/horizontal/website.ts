/**
 * THE WEBSITE THE APP HOSTS FOR HIM, ONE CONTRACT (entity contracts, G3.14c, 10-18). Horizontal: every business can have
 * one, at /p/<id>.
 *
 * One per business, on the business's own row (its id is the business's), in typed parts: the draft he is changing and
 * when it was written, what is live and when it went, and the versions it replaced, newest first. Every write goes
 * through WEBSITE_STORE, by way of server/siteBuilder.ts (saveDraft, publishSite): each change is a line on the record of
 * changes, so "put it back" is that line's undo (undo_edit and answer_changes), never a copy kept in memory.
 *
 * DOCUMENTS, NOT FACTS (kept JSON, 0045 checked each): the draft and what is live are page documents (the words and photos
 * as laid out, rendered whole; no figure, day or contact of the business is kept in them: the phone, the address, the
 * hours, the rating come from the records on every request); the earlier versions are kept verbatim for the record and
 * never read for a value; and siteContent keeps the raw reads made to write it (his own website's words, what the public
 * web says and its cited sources, his site's pages read whole) handed to the writer whole. Every value read OUT of those
 * reads is a typed fact below: when each was made and the address read, what failed, the photos and social links found,
 * whether his site blocked the read, how many pages were drawn by script.
 */
import { z } from "zod";
import { businesses } from "../../../drizzle/schema";
import { defineEntity } from "../defineEntity";
import { fact } from "../facts";
import { DRAWN_VERSIONS, TEMPLATE_KEYS } from "../../design/templates";
import { entityStore, registerDomainUndo } from "../store";
import { nullsStated } from "../stated";

const words = z.string();
const PHOTO = z.string().nullable().optional();

/** The website's words and photos, as siteBuilder.ts SiteContent keeps them. */
export const SITE_CONTENT = z.object({
  headline: words,
  tagline: words,
  about: words,
  services: z.array(z.object({ name: words, detail: words })),
  whyUs: z.array(z.object({ title: words, detail: words })),
  praise: z.array(words),
  sections: z.array(z.object({ title: words, body: words, photo: PHOTO })),
  heroPhoto: PHOTO,
  gallery: z.array(z.string()).optional(),
  blockPhotos: z.object({ about: z.string().optional(), services: z.string().optional(), whyUs: z.string().optional() }).optional(),
  cta: z.object({ label: words, kind: z.enum(["call", "email", "chat"]) }).nullable().optional(),
  social: z.object({
    instagram: z.string().optional(), facebook: z.string().optional(), linkedin: z.string().optional(), x: z.string().optional(),
    youtube: z.string().optional(), tiktok: z.string().optional(), yelp: z.string().optional(), google: z.string().optional(),
  }).optional(),
});

/** The reads that make the website's sources (siteSources.ts SourceRead), each by its words. */
export const SOURCE_READS = ["finding their website", "reading their website", "the public web search", "copying their photos"] as const;

/** One version that was live before, and when it went live. */
export const SITE_VERSION = z.object({ at: z.string().min(1), content: SITE_CONTENT });

export const WEBSITE = defineEntity({
  name: "website",
  label: "website",
  owner: "horizontal",
  table: businesses,
  idColumn: businesses.id,
  tenantColumn: businesses.id,
  changeKind: "website",
  labelField: "name", identity: ["name"],
  facts: {
    name: fact.text({ label: "business", column: businesses.name, maxLength: 255, describe: "The business the website is for (read only here)." }),
    draft: fact.object({ label: "draft", column: businesses.siteDraft, shape: SITE_CONTENT, describe: "The website as he is changing it: not live until he publishes it." }),
    draftAt: fact.datetime({ label: "draft written", column: businesses.siteDraftAt, describe: "When the draft was last written." }),
    live: fact.object({ label: "live website", column: businesses.siteLive, shape: SITE_CONTENT, describe: "What is live at his address now." }),
    publishedAt: fact.datetime({ label: "published", column: businesses.sitePublishedAt, describe: "When what is live went live." }),
    history: fact.list({ label: "earlier versions", column: businesses.siteHistory, item: SITE_VERSION, describe: "The versions that were live before, newest first." }),
    // What was read to write it, each value typed (0045; were inside siteContent). Kept by siteSources.ts and siteCrawl.ts.
    crawledAt: fact.datetime({ label: "your site read", column: businesses.siteCrawledAt, describe: "When his own website was last read whole." }),
    crawlAddress: fact.text({ label: "address read", column: businesses.siteCrawlAddress, maxLength: Number.MAX_SAFE_INTEGER, describe: "The address of his website that was read, as normalised." }),
    crawlBlocked: fact.boolean({ label: "your site refused the read", column: businesses.siteCrawlBlocked, describe: "His website refuses automated readers." }),
    crawlRendered: fact.integer({ label: "pages drawn by script", column: businesses.siteCrawlRendered, unit: "count", min: 0, describe: "How many pages of that read were opened in the browser." }),
    sourcesAt: fact.datetime({ label: "sources gathered", column: businesses.siteSourcesAt, describe: "When what the website is written from was last gathered." }),
    sourcesAddress: fact.text({ label: "website read", column: businesses.siteSourcesAddress, maxLength: Number.MAX_SAFE_INTEGER, describe: "His website's address then." }),
    sourcesFailed: fact.list({ label: "reads that failed", column: businesses.siteSourcesFailed, item: z.enum(SOURCE_READS), describe: "The reads that failed or ran out of time then; read again on the next ask." }),
    // HIS ANSWER ON OUTSIDE SOURCES (tracker 21-25 W1): written by build_website's door only, from his own words (DECISIONS 1ck 1).
    sourcesHis: fact.list({ label: "your own sites", column: businesses.siteSourcesHis, item: z.string().min(1), describe: "The web addresses he says are his own: only these are read as his site." }),
    webContentYes: fact.boolean({ label: "web content allowed", column: businesses.siteWebContentYes, describe: "His yes to put on his site what a web lookup found about a firm of his name." }),
    foundPhotosYes: fact.boolean({ label: "found photos allowed", column: businesses.siteFoundPhotosYes, describe: "His yes to use photos from those sources (not his uploads)." }),
    sourcesSaidAt: fact.datetime({ label: "said", column: businesses.siteSourcesSaidAt, describe: "When he said it." }),
    sourcesSaidBy: fact.integer({ label: "said by", column: businesses.siteSourcesSaidBy, unit: "count", min: 1, describe: "The login that said it, by id." }),
    // THE TEMPLATE IT IS DRAWN WITH (2.12, 0232): classic / 2026-11 for every one made before; another only on his word.
    drawnTemplate: fact.enum({ label: "design", column: businesses.drawnTemplate, vocabulary: TEMPLATE_KEYS, describe: "The design it is drawn with." }),
    drawnVersion: fact.enum({ label: "design version", column: businesses.drawnVersion, vocabulary: DRAWN_VERSIONS, describe: "The version of that design." }),
    sourcePhotos: fact.list({ label: "photos from your site", column: businesses.siteSourcePhotos, item: z.string().min(1), describe: "The photos copied from his own website into the library: our addresses." }),
    sourceInstagram: fact.text({ label: "Instagram", column: businesses.sourceInstagram, maxLength: Number.MAX_SAFE_INTEGER, describe: "His Instagram, as his website links it." }),
    sourceFacebook: fact.text({ label: "Facebook", column: businesses.sourceFacebook, maxLength: Number.MAX_SAFE_INTEGER, describe: "His Facebook, as his website links it." }),
    sourceLinkedin: fact.text({ label: "LinkedIn", column: businesses.sourceLinkedin, maxLength: Number.MAX_SAFE_INTEGER, describe: "His LinkedIn, as his website links it." }),
    sourceX: fact.text({ label: "X", column: businesses.sourceX, maxLength: Number.MAX_SAFE_INTEGER, describe: "His X profile, as his website links it." }),
    sourceYoutube: fact.text({ label: "YouTube", column: businesses.sourceYoutube, maxLength: Number.MAX_SAFE_INTEGER, describe: "His YouTube, as his website links it." }),
    sourceTiktok: fact.text({ label: "TikTok", column: businesses.sourceTiktok, maxLength: Number.MAX_SAFE_INTEGER, describe: "His TikTok, as his website links it." }),
    sourceYelp: fact.text({ label: "Yelp", column: businesses.sourceYelp, maxLength: Number.MAX_SAFE_INTEGER, describe: "His Yelp page, as his website links it." }),
  },
  keptByDoors: { drawnTemplate: "set by the draw door (design/render.ts) from his word on a design, never passed", drawnVersion: "set with its template by the draw door, never passed" },
  create: { required: ["name"], forbidden: { draft: "a website is written by build_website", live: "a website goes live by publishing it" } },
  update: { forbidden: { name: "the business's name is its profile's (kind business, op update)" } },
  search: { exclude: Object.fromEntries((["draft", "live", "history", "draftAt", "publishedAt", "crawledAt", "crawlAddress", "crawlBlocked", "crawlRendered", "sourcesAt", "sourcesAddress", "sourcesFailed", "sourcePhotos", "sourceInstagram", "sourceFacebook", "sourceLinkedin", "sourceX", "sourceYoutube", "sourceTiktok", "sourceYelp"] as const).map((k) => [k, "the website is one per business, read whole"])) },
});


export const WEBSITE_STORE = entityStore(WEBSITE);

/**
 * A DRAFT EDIT PUT BACK (edit_website, op "edit"; undo_edit and answer_changes): the draft and when it was written, as
 * they were before it, written as the line's undo. What was published since stays live.
 */
registerDomainUndo(WEBSITE.changeKind, ["edit"], async (businessId, change) => {
  const back = Object.fromEntries((["draft", "draftAt"] as const).filter((k) => k in change.before).map((k) => [k, change.before[k] ?? null]));
  const w = await WEBSITE_STORE.update(businessId, change.recordId, back, { op: "edit", clear: nullsStated(back) });
  if (!w.ok) return { said: w.refused, undone: false };
  return { said: "Put back. **The website draft** reads as it did before the last change.", undone: true };
});
