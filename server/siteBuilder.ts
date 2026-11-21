/**
 * THE BUSINESS'S WEBSITE (ROADMAP "The table", New feature 17).
 *
 * The owner, 2026-09-26/27: a business website that feels like a modern tech company's,
 * with a real-time AI side: the average rating across review sources, what people say, what
 * the business does and why it is different, how to get in touch, announcements, offers,
 * events, video reviews, and a box that answers questions. It changes as the records change,
 * and the owner edits it by talking ("add our podcast room to the website").
 *
 * Two kinds of content, kept apart on purpose:
 *   - WORDS the owner approves (headline, about, services, why us, sections): written once
 *     from what is on file, kept as a DRAFT, changed by instruction, and made LIVE only when
 *     the owner says publish. Stored in the website's typed parts (siteDraft, siteLive, their days; G3.14c), what was
 *     read to write it in its typed columns and siteContent's raw reads (siteReads.ts, 0045).
 *   - FACTS that move on their own (rating, review quotes, offers, news, events, photos,
 *     approved video reviews): read from the records on every request, never written into
 *     the words, so the page is current without anyone touching it.
 *
 * Claude's words are a DRAFT the owner reads before publishing; no pattern drops a sentence
 * of them (Improvement 34). Figures that move (rating, reviews, offers, events) come from the
 * records on every request, never from the words.
 *
 * PUBLIC and UNAUTHENTICATED output: every value goes through esc() or jsonLd(). Shared code:
 * no trade's vocabulary here (verticals/isolation.test). Not server/website.ts, which reads a
 * business's OTHER website for signals.
 */
import { createHmac } from "node:crypto";
import { ENV } from "./_core/env";
import { invokeLLM } from "./_core/llm";
import {
  getBusinessById,
  getBusinessEventsByBusinessId,
  getMediaAssetsByBusinessId,
  getReviewsByBusinessId,
  updateBusiness,
} from "./db";
import { pageRows } from "./pages";
import { liveOffers } from "./offers";
import { extractJsonObject } from "./businessContext";
import { compactHours } from "./hoursEdit";
import { getLivePage, type LivePageBlock } from "./livePage";
import { esc, jsonLd } from "./micrositePublic";
import { resolveAccents } from "./micrositePalettes";
import { ownPictures } from "./pictureMaker";
import { schemaTypeFor } from "./schemaMarkup";
import { gatherSources, sourcesAsFacts, type SiteSources } from "./siteSources";
import { linkSecret } from "./_core/settings";
import type { SiteCrawl } from "./siteCrawl";
import { FAIR_HOUSING_RULES } from "./fairHousing";
import { WEBSITE, WEBSITE_STORE } from "./entities/horizontal/website";
import { crawlOf, sourcesOf, sourcesWrite, type SiteReadColumns } from "./siteReads";
import { inOneTransaction } from "./tenant";
import { sameValue } from "../shared/sameValue";
import { starsSaid } from "../shared/reviewWords";

/* ── The stored words ──────────────────────────────────────────────────────── */

export const SOCIAL_KEYS = ["instagram", "facebook", "linkedin", "x", "youtube", "tiktok", "yelp", "google"] as const;
type SocialKey = (typeof SOCIAL_KEYS)[number];

export type SiteContent = {
  headline: string;
  tagline: string;
  about: string;
  services: Array<{ name: string; detail: string }>;
  whyUs: Array<{ title: string; detail: string }>;
  /** What reviewers praise, as short themes. Empty when there are no reviews to read. */
  praise: string[];
  /** Sections the owner added by asking ("add a section about our podcast room"). A section
   *  can carry one of the owner's photos ("put this photo in the podcast room section"). */
  sections: Array<{ title: string; body: string; photo?: string | null }>;
  heroPhoto?: string | null;
  /** Photos the owner put in the gallery, shown first there, newest placed first. */
  gallery?: string[];
  /** A photo inside one of the standing parts of the page ("add this to the about section"). */
  blockPhotos?: Partial<Record<PhotoBlock, string>>;
  cta?: { label: string; kind: "call" | "email" | "chat" } | null;
  social?: Partial<Record<SocialKey, string>>;
};

/** The standing parts of the page that can carry a photo. */
export const PHOTO_BLOCKS = ["about", "services", "whyUs"] as const;
export type PhotoBlock = (typeof PHOTO_BLOCKS)[number];
const BLOCK_NAME: Record<PhotoBlock, string> = { about: "About", services: "What we do", whyUs: "Why us" };

export type SiteStore = {
  draft?: SiteContent | null;
  live?: SiteContent | null;
  draftAt?: string | null;
  publishedAt?: string | null;
  /** The last live versions, newest first, for "put back the old one". */
  history?: Array<{ at: string; content: SiteContent }>;
  /** What was read from their own website and the public web at the last build (siteSources.ts). */
  sources?: SiteSources | null;
  /** Their website read whole (siteCrawl.ts: readCrawl, saveCrawl), kept a week for the Settings button. */
  crawl?: SiteCrawl | null;
};

export type SiteBiz = SiteReadColumns & {
  id: number; name?: string | null; industry?: string | null; vertical?: string | null;
  /** His site's address words (0174, sitePublic.ts). */
  siteSlug?: string | null;
  address?: string | null; phone?: string | null; email?: string | null; website?: string | null;
  openingHours?: string[]; knowledgeBase?: string | null; websiteSummary?: string | null; crewMemory?: string | null;
  brandTone?: string | null; googleRating?: string | number | null; googleReviewCount?: number | null;
  googlePhotoUrl?: string | null; brandPhotoUrls?: string[] | null; googlePlaceId?: string | null;
  /** The website's typed parts (G3.14c; entities/horizontal/website.ts), as the business row keeps them. */
  siteDraft?: unknown; siteDraftAt?: Date | string | null; siteLive?: unknown; sitePublishedAt?: Date | string | null; siteHistory?: unknown;
};

/**
 * THE WEBSITE AS ITS STORE READS IT (G3.14c): its typed parts through the website contract's projection (a part kept
 * before it was typed is read as it is kept, never dropped), and what was read to write it and his own site read whole
 * (siteReads.ts: their values from their columns, their raw reads from siteContent). Pure.
 */
export function readStore(biz: SiteBiz): SiteStore {
  const sources = sourcesOf(biz);
  const crawl = crawlOf(biz);
  const p = WEBSITE.project(biz as unknown as Record<string, unknown>);
  const part = <T>(k: string): T | null => (p.facts[k] ?? p.untyped[k] ?? null) as T | null;
  return {
    draft: part<SiteContent>("draft"),
    live: part<SiteContent>("live"),
    draftAt: part<string>("draftAt"),
    publishedAt: part<string>("publishedAt"),
    history: part<Array<{ at: string; content: SiteContent }>>("history") ?? [],
    ...(sources ? { sources } : {}),
    ...(crawl ? { crawl } : {}),
  };
}

/**
 * THE WEBSITE THIS APP HOSTS FOR HIM, AS TEXT (the test lane's H1, 10-12: the audit, the keyword plan, replace_everywhere
 * and the crawler check each read something else and said his site was not on file, named nothing, or held no phone,
 * while it was live at /p/<id>). Every word the page says, in order. Pure.
 */
export function siteText(c: SiteContent | null | undefined): string {
  if (!c) return "";
  return [
    c.headline, c.tagline, c.about,
    ...(c.services ?? []).flatMap((x) => [x.name, x.detail]),
    ...(c.whyUs ?? []).flatMap((x) => [x.title, x.detail]),
    ...(c.praise ?? []),
    ...(c.sections ?? []).flatMap((x) => [x.title, x.body]),
    c.cta?.label ?? "",
  ].filter((x): x is string => typeof x === "string" && !!x.trim()).join("\n");
}

/** Whether the app hosts a published website for him (its live content is on file). Pure. */
export const hostsLiveSite = (biz: SiteBiz): boolean => !!readStore(biz).live;


const base = () => String(ENV.appUrl ?? "").replace(/\/$/, ""); // parse-only: URL syntax
/** His site's home address (0174: /<siteSlug>, never his account number); his draft opens at it for him signed in (draftAccess.ts). */
export const siteUrl = (biz: { id: number; siteSlug?: string | null }) => {
  if (!biz.siteSlug) throw new Error(`business #${biz.id} has no site address on file`);
  return `${base()}/${biz.siteSlug}`;
};
/** His draft's address: his site's own, opened for him signed in, never a token in the address (tracker 21-25 W4). */
export const draftUrl = (biz: { id: number; siteSlug?: string | null }) => siteUrl(biz);

/** Whole, never cut mid-word (the desk's order 6, 10-13): a page shows the whole of what it says, or leaves the item off. */
const str = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""); // parse-only: whitespace and line breaks
const httpUrl = (v: unknown) => (typeof v === "string" && /^https:\/\/[^\s"'<>\\]+$/i.test(v.trim()) ? v.trim() : ""); // parse-only: URL syntax

/** Coerce whatever the model returned into the shape, dropping anything off-shape. */
export function cleanContent(raw: unknown): SiteContent {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const social: Partial<Record<SocialKey, string>> = {};
  const so = (o.social && typeof o.social === "object" ? o.social : {}) as Record<string, unknown>;
  for (const k of SOCIAL_KEYS) { const u = httpUrl(so[k]); if (u) social[k] = u; }
  const ctaRaw = (o.cta && typeof o.cta === "object" ? o.cta : null) as Record<string, unknown> | null;
  const ctaKind = ctaRaw && ["call", "email", "chat"].includes(String(ctaRaw.kind)) ? (String(ctaRaw.kind) as "call" | "email" | "chat") : null; // parse-only: membership in a typed list, our own keys or ids
  const defaultLabel = { call: "Call us", email: "Email us", chat: "Ask us anything" } as const;
  return {
    headline: str(o.headline),
    tagline: str(o.tagline),
    about: str(o.about),
    services: list(o.services).map((s) => ({ name: str(s.name), detail: str(s.detail) })).filter((s) => s.name),
    whyUs: list(o.whyUs).map((s) => ({ title: str(s.title), detail: str(s.detail) })).filter((s) => s.title),
    praise: (Array.isArray(o.praise) ? o.praise : []).map((p) => str(p)).filter(Boolean),
    sections: list(o.sections)
      .map((s) => ({ title: str(s.title), body: str(s.body), ...(httpUrl(s.photo) ? { photo: httpUrl(s.photo) } : {}) }))
      .filter((s) => s.title && (s.body || s.photo)),
    heroPhoto: httpUrl(o.heroPhoto) || null,
    gallery: Array.from(new Set((Array.isArray(o.gallery) ? o.gallery : []).map(httpUrl).filter(Boolean))),
    blockPhotos: (() => {
      const b = (o.blockPhotos && typeof o.blockPhotos === "object" ? o.blockPhotos : {}) as Record<string, unknown>;
      const out: Partial<Record<PhotoBlock, string>> = {};
      for (const k of PHOTO_BLOCKS) { const u = httpUrl(b[k]); if (u) out[k] = u; }
      return out;
    })(),
    cta: ctaKind ? { kind: ctaKind, label: str(ctaRaw!.label) || defaultLabel[ctaKind] } : null,
    social,
  };
}

/* ── What we know, as the model's only source ───────────────────────────────── */

async function factsFor(biz: SiteBiz, sources?: SiteSources | null, /** What he said about the business in this message, as Claude passed it (`about`). */ about?: string | null): Promise<string> {
  const reviews = (await getReviewsByBusinessId(biz.id)) as Array<{ rating: number | null; reviewText?: string | null }>;
  const said = reviews
    .filter((r) => typeof r.reviewText === "string" && r.reviewText.trim().length > 20)
    .map((r) => `- (${starsSaid(r.rating)}) ${String(r.reviewText).replace(/\s+/g, " ")}`); // parse-only: whitespace and line breaks
  return [
    `Business: ${biz.name ?? ""}`,
    // HIS OWN WORDS IN THE ASK (the bridge, 10-06): "we do industrial and flex leasing and sales
    // around three towns" never reached the writer, so the site could say only the kind of
    // business and the town. Claude passes them as `about`; they are a fact like any on file.
    about?.trim() ? `What the owner said about the business just now: ${about.replace(/\s+/g, " ").trim()}` : "", // parse-only: whitespace and line breaks
    // Each kind on file under its own name (BUILD-1031 rule 4): the fine-grained type, and the industry when one was chosen.
    biz.vertical ? `Kind of business: ${biz.vertical}` : "",
    biz.industry && biz.industry !== "other" ? `Industry: ${biz.industry}` : "",
    biz.address ? `Address: ${biz.address}` : "",
    biz.phone ? `Phone: ${biz.phone}` : "",
    biz.email ? `Email: ${biz.email}` : "",
    biz.website ? `Their other website: ${biz.website}` : "",
    compactHours(biz.openingHours ?? []) ? `Hours: ${compactHours(biz.openingHours ?? [])}` : "",
    biz.googleRating ? `Google rating: ${biz.googleRating}${biz.googleReviewCount != null ? ` from ${biz.googleReviewCount} reviews` : ", review count not on file"}` : "",
    biz.brandTone ? `How they sound: ${biz.brandTone}` : "",
    biz.websiteSummary ? `From their website:\n${String(biz.websiteSummary)}` : "",
    biz.knowledgeBase ? `What the owner told us:\n${String(biz.knowledgeBase)}` : "",
    biz.crewMemory ? `Facts learned in conversation:\n${String(biz.crewMemory)}` : "",
    said.length ? `What customers wrote:\n${said.join("\n")}` : "",
    sourcesAsFacts(sources ?? readStore(biz).sources),
  ].filter(Boolean).join("\n\n");
}

/** The writer's Claude model when one is set for it; the general Claude model otherwise. */
function writer(): { model?: string } {
  const model = (process.env.SITE_MODEL ?? process.env.CHAT_COMPOSE_MODEL ?? "").trim();
  return model ? { model } : {};
}

const SHAPE = `{"headline":"...","tagline":"...","about":"...","services":[{"name":"...","detail":"..."}],"whyUs":[{"title":"...","detail":"..."}],"praise":["..."],"sections":[{"title":"...","body":"..."}],"heroPhoto":null,"cta":{"kind":"call","label":"..."},"social":{"instagram":"https://..."}}`;

const RULES = [
  "Write like the website of a modern, well-designed company: confident, warm, specific, short sentences. No cliches (\"look no further\", \"one-stop shop\", \"we pride ourselves\").",
  "Use ONLY the facts given. Never invent a number, price, year, award, statistic, name, service or promise. If a fact is not given, leave it out.",
  "headline: at most 8 words, what the business is for the customer. tagline: one sentence. about: two or three sentences.",
  "services: 3 to 6 things the business actually offers, each with one line on what it does for the customer.",
  "whyUs: 3 things that make it different, only from the facts (reviews count as facts).",
  "praise: 3 to 5 short themes customers PRAISE, only if customer reviews are given; otherwise an empty list. Only what they liked: never a complaint, a request or a wish.",
  "cta.kind: \"call\" when there is a phone number, else \"email\" when there is an email, else \"chat\".",
  "social: only links that appear in the facts. No em dashes anywhere.",
];
const WHOLE = "Return STRICT JSON only, in this shape: " + SHAPE;

/**
 * A change returns only what changes (Improvement 22). The whole site was written back for
 * every change, about two thousand words of output to move one headline, and output is where
 * the seconds go. Both worked examples are here because a shape the model is only TOLD about
 * is a shape it does not produce (CLAUDE.md, prompting rule 1).
 */
const ONLY_CHANGES = [
  "Return STRICT JSON with ONLY the top-level fields that change, each with its complete new value. Leave out every field that stays the same. A list (services, whyUs, praise, sections) is returned whole, with the items that stay.",
  `Example, "change the headline to Music lives here": {"headline":"Music lives here"}`,
  `Example, "add a section about our podcast room" on a site with one section: {"sections":[{"title":"Our lounge","body":"(its words, unchanged)"},{"title":"Podcast room","body":"..."}]}`,
  "Nothing to change: {}. The fields and their shape: " + SHAPE,
].join("\n");

/** The fields a change may set. The owner's placed photos are not among them. */
const CHANGEABLE = ["headline", "tagline", "about", "services", "whyUs", "praise", "sections", "heroPhoto", "cta", "social"] as const;

/** The site with a change applied: the fields the change names replace theirs, the rest stay. */
export function applyChange(current: SiteContent, change: unknown): SiteContent {
  const o = (change && typeof change === "object" ? change : {}) as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const k of CHANGEABLE) if (k in o) picked[k] = o[k];
  return keepPlacedPhotos(current, cleanContent({ ...current, ...picked }));
}

/** Claude's JSON for the site. A failed call throws its own error; a reply with no JSON says so (the owner, 10-05). */
async function askForJson(system: string, user: string): Promise<Record<string, unknown>> {
  const started = Date.now();
  const r = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "system", content: system }, { role: "user", content: user }],
    ...writer(),
  });
  const c = r.choices?.[0]?.message?.content;
  const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : (p as { text?: string }).text ?? "")).join("") : "";
  console.log(`[siteBuilder] model ${Date.now() - started}ms, ${text.length} chars back`);
  const obj = extractJsonObject(text) as Record<string, unknown> | null;
  if (!obj) throw new Error(`The website was not written: the AI's reply had no JSON in it: ${text.slice(0, 300) || "(empty)"}`);
  return obj;
}

async function askForContent(system: string, user: string): Promise<SiteContent> {
  return cleanContent(await askForJson(system, user));
}

/**
 * A first draft from everything on file AND everything public (Improvement 20): the business's
 * own website and the public web are read first (siteSources.ts), so a thin account still gets
 * a full site. Their social links and their own photos go on as found, not as the model wrote
 * them. A failed model call throws its own error.
 */
export async function buildSiteDraft(
  biz: SiteBiz,
  /** The owner's first change, when the first thing they asked for was a change (Improvement 22): written in the same pass. */
  ask?: { instruction: string; photoUrl?: string | null },
  /** What he said about the business in this message (build_website's `about`), as Claude passed it. */
  about?: string | null,
): Promise<{ content: SiteContent; sources: SiteSources }> {
  const sources = await gatherSources(biz as never, readStore(biz).sources);
  const facts = await factsFor(biz, sources, about);
  const made = await askForContent(
    `You write the website for a business, from its records and what is public about it.\n\n${[...RULES, WHOLE].map((r) => `- ${r}`).join("\n")}\n- Their own website and the public web are facts too; prefer what the business says about itself.`,
    [
      `The facts:\n\n${facts}`,
      ask ? `The owner's first change, to make in this draft: "${ask.instruction}"` : "",
      ask?.photoUrl ? `The photo they mean (set it as heroPhoto if they asked for a photo at the top): ${ask.photoUrl}` : "",
    ].filter(Boolean).join("\n\n"),
  );
  const checked = made;
  // A photo is chosen, not written: only one we were handed or found on their own site.
  if (checked.heroPhoto && checked.heroPhoto !== ask?.photoUrl && !(sources.photos ?? []).includes(checked.heroPhoto)) checked.heroPhoto = null; // parse-only: membership in a typed list, our own keys or ids
  return { content: withFoundMedia(checked, sources), sources };
}

/** Their social links and their own photos from what was found: the top photo, then the gallery. */
export function withFoundMedia(c: SiteContent, sources: SiteSources | null | undefined): SiteContent {
  const social = { ...(c.social ?? {}) };
  for (const [k, v] of Object.entries(sources?.social ?? {})) {
    const url = httpUrl(v);
    if (url && (SOCIAL_KEYS as readonly string[]).includes(k) && !social[k as SocialKey]) social[k as SocialKey] = url; // parse-only: membership in a typed list, our own keys or ids
  }
  const photos = (sources?.photos ?? []).map(httpUrl).filter(Boolean);
  const heroPhoto = c.heroPhoto || photos[0] || null;
  const gallery = Array.from(new Set([...(c.gallery ?? []), ...photos.filter((p) => p !== heroPhoto)]));
  return { ...c, social, heroPhoto, gallery };
}

/**
 * The draft with the owner's instruction applied. Only what was asked changes; the model
 * returns the whole content, which stays a draft until the owner publishes it.
 */
export async function editSiteDraft(biz: SiteBiz, current: SiteContent, instruction: string, photoUrl?: string | null): Promise<SiteContent> {
  const facts = await factsFor(biz);
  // The words only: the owner's placed photos are not the model's to copy or to change.
  const { gallery: _g, blockPhotos: _b, ...words } = current;
  const change = await askForJson(
    `You change a business's website exactly as the owner asks, and nothing else.\n\n${RULES.map((r) => `- ${r}`).join("\n")}\n- New words may use facts from the owner's instruction.\n- ${ONLY_CHANGES}`,
    [
      `The owner said: "${instruction}"`,
      photoUrl ? `The photo they mean (set it as heroPhoto if they asked for a photo at the top): ${photoUrl}` : "",
      `The website now:\n${JSON.stringify(words)}`,
      `The facts on file:\n\n${facts}`,
    ].filter(Boolean).join("\n\n"),
  );
  const checked = applyChange(current, change);
  // A photo is chosen by the owner, not written: only an address we were handed may go on.
  if (checked.heroPhoto && checked.heroPhoto !== current.heroPhoto && checked.heroPhoto !== photoUrl) checked.heroPhoto = current.heroPhoto ?? null;
  return checked;
}

/**
 * The photos the owner placed (gallery, inside a part, inside a section) survive a rewrite.
 * The model is not shown these fields in the shape it copies, so its answer would drop them
 * all; they are chosen by the owner, not written, so they come from the version before.
 * A section keeps its photo when its title stays the same.
 */
export function keepPlacedPhotos(before: SiteContent, after: SiteContent): SiteContent {
  const photoOf = new Map(before.sections.filter((s) => s.photo).map((s) => [s.title.toLowerCase(), s.photo!] as const));
  return {
    ...after,
    gallery: before.gallery ?? [],
    blockPhotos: before.blockPhotos ?? {},
    sections: after.sections.map((s) => {
      const kept = photoOf.get(s.title.toLowerCase());
      return kept ? { title: s.title, body: s.body, photo: kept } : { title: s.title, body: s.body };
    }),
  };
}

/* ── The owner's photos, placed ─────────────────────────────────────────────── */

export type PhotoPlace = { kind: "top" } | { kind: "gallery" } | { kind: "block"; block: PhotoBlock } | { kind: "section"; index: number };

/** The section with exactly this title, as the site lists it; never a part of one (the owner's rule 14, 10-16). -1 for none. */
export function findSection(c: SiteContent, title: string): number {
  const t = title.trim().toLowerCase();
  if (!t) return -1;
  // resolver-ok: a website section's title in the site's own structure, not a record
  return c.sections.findIndex((s) => s.title.toLowerCase() === t);
}

const photoCount = (n: number) => (n === 1 ? "a photo" : `${n} photos`);

/**
 * The owner's photos put where they asked. A place that holds one photo (the top, a part, a
 * section) takes the first; the rest go to the gallery, and the words say so. No model call:
 * where a photo goes is the owner's choice, not something to write.
 */
export function placePhotos(c: SiteContent, place: PhotoPlace, urls: string[]): { content: SiteContent; said: string[] } {
  const photos = Array.from(new Set(urls.map(httpUrl).filter(Boolean)));
  if (!photos.length) return { content: c, said: [] };
  const toGallery = (list: string[]) => Array.from(new Set([...list, ...(c.gallery ?? [])]));
  const said: string[] = [];
  let next: SiteContent = { ...c };
  let rest = photos;
  if (place.kind === "top") {
    next.heroPhoto = photos[0];
    said.push("a photo at the top");
    rest = photos.slice(1);
  } else if (place.kind === "block") {
    next.blockPhotos = { ...(c.blockPhotos ?? {}), [place.block]: photos[0] };
    said.push(`a photo in the ${BLOCK_NAME[place.block]} section`);
    rest = photos.slice(1);
  } else if (place.kind === "section") {
    next.sections = c.sections.map((s, i) => (i === place.index ? { ...s, photo: photos[0] } : s));
    said.push(`a photo in the "${c.sections[place.index]?.title ?? ""}" section`);
    rest = photos.slice(1);
  }
  if (rest.length) {
    next = { ...next, gallery: toGallery(rest) };
    said.push(place.kind === "gallery" ? `${photoCount(rest.length)} in the gallery` : `the other ${rest.length === 1 ? "one" : rest.length} in the gallery`);
  }
  return { content: next, said };
}

/**
 * THE DRAFT WRITTEN, THROUGH THE WEBSITE'S STORE (G3.14c): the draft and when it was written, logged as a change under its
 * op (build, edit, photos, replace), so "put it back" is that line's undo. What was read to write it (sources) is kept in
 * the same transaction: its values in their columns, its raw reads in siteContent (siteReads.ts). A refusal throws: a
 * draft said saved is saved.
 */
export async function saveDraft(biz: SiteBiz, content: SiteContent, sources?: SiteSources | null, ctx: { op?: string; said?: string } = {}): Promise<void> {
  await inOneTransaction(biz.id, async () => {
    if (sources) await updateBusiness(biz.id, sourcesWrite(sources, biz.siteContent));
    const w = await WEBSITE_STORE.update(biz.id, biz.id, { draft: content, draftAt: new Date().toISOString() }, {
      op: ctx.op ?? "edit", ...(ctx.said ? { said: ctx.said } : {}),
    });
    if (!w.ok) throw new Error(`The website draft was not saved: ${w.refused}`);
  });
}

/**
 * Put the draft live, keeping the version it replaces, through the website's store (op "publish"). False when there is no
 * draft. A refusal throws.
 */
export async function publishSite(biz: SiteBiz): Promise<boolean> {
  const store = readStore(biz);
  if (!store.draft) return false;
  const at = new Date().toISOString();
  const history = [
    ...(store.live ? [{ at: store.publishedAt ?? at, content: store.live }] : []),
    ...(store.history ?? []),
  ];
  const w = await WEBSITE_STORE.update(biz.id, biz.id, { live: store.draft, publishedAt: at, history }, { op: "publish" });
  if (!w.ok) throw new Error(`The website was not published: ${w.refused}`);
  return true;
}

/** What changed between two versions, in plain words, for the reply. */
export function describeChange(before: SiteContent | null | undefined, after: SiteContent): string[] {
  if (!before) return [];
  const out: string[] = [];
  // The old words with the new (the test lane's H1 2, 10-13: only the new headline was said).
  if (before.headline !== after.headline) out.push(`headline now "${after.headline}"${before.headline ? ` (was "${before.headline}")` : ""}`);
  if (before.tagline !== after.tagline) out.push("a new line under the headline");
  if (before.about !== after.about) out.push("the About text rewritten");
  const names = (l: Array<{ name?: string; title?: string }>) => new Set(l.map((x) => x.name ?? x.title ?? ""));
  const added = (a: Array<{ name?: string; title?: string }>, b: Array<{ name?: string; title?: string }>) => Array.from(names(b)).filter((n) => !names(a).has(n));
  const gone = (a: Array<{ name?: string; title?: string }>, b: Array<{ name?: string; title?: string }>) => Array.from(names(a)).filter((n) => !names(b).has(n));
  for (const n of added(before.sections, after.sections)) out.push(`section added: "${n}"`);
  for (const n of gone(before.sections, after.sections)) out.push(`section removed: "${n}"`);
  for (const n of added(before.services, after.services)) out.push(`service added: "${n}"`);
  for (const n of gone(before.services, after.services)) out.push(`service removed: "${n}"`);
  if (!sameValue(before.praise, after.praise)) out.push("what people praise updated");
  if ((before.heroPhoto ?? "") !== (after.heroPhoto ?? "")) out.push("a new photo at the top");
  const addedToGallery = (after.gallery ?? []).filter((u) => !(before.gallery ?? []).includes(u)).length; // parse-only: membership in a typed list, our own keys or ids
  if (addedToGallery) out.push(`${photoCount(addedToGallery)} added to the gallery`);
  for (const k of PHOTO_BLOCKS) {
    if ((before.blockPhotos?.[k] ?? "") !== (after.blockPhotos?.[k] ?? "") && after.blockPhotos?.[k]) out.push(`a photo in the ${BLOCK_NAME[k]} section`);
  }
  for (const s of after.sections) {
    const was = before.sections.find((b) => b.title === s.title);
    if (s.photo && was && was.photo !== s.photo) out.push(`a photo in the "${s.title}" section`);
  }
  if (!sameValue(before.social ?? {}, after.social ?? {})) out.push("social links updated");
  if (!sameValue(before.cta, after.cta)) out.push(`main button now "${after.cta?.label ?? ""}"`);
  return out;
}

/* ── The facts that move on their own ───────────────────────────────────────── */

export type SiteView = {
  rating: { average: number; count: number; sources: Array<{ name: string; rating: number; count: number }> } | null;
  quotes: Array<{ name: string; rating: number; text: string; source: string }>;
  offers: Array<{ title: string; description: string; until: string }>;
  news: LivePageBlock[];
  events: Array<{ name: string; when: string; description: string }>;
  pages: Array<{ title: string; url: string }>;
  photos: string[];
  videos: string[];
  videoReviews: Array<{ url: string; caption: string }>;
};

const SOURCE_NAME: Record<string, string> = { google: "Google", yelp: "Yelp", facebook: "Facebook", tripadvisor: "Tripadvisor", trustpilot: "Trustpilot" };
const niceDate = (d: unknown) => {
  const t = d ? Date.parse(String(d)) : NaN;
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/**
 * The average across sources: Google's own rating and count as the profile holds them, plus
 * the other platforms' reviews on file. Google rows on file are left out of the sum when the
 * profile has Google's own figures, because Google's count already includes them.
 */
export function ratingAcross(biz: SiteBiz, reviews: Array<{ rating: number | null; platform?: string | null }>): SiteView["rating"] {
  const sources: Array<{ name: string; rating: number; count: number }> = [];
  const gRating = Number(biz.googleRating);
  const gCount = Number(biz.googleReviewCount);
  const googleRows = reviews.filter((r) => (r.platform ?? "").toLowerCase() === "google" && Number(r.rating) > 0);
  if (gRating > 0 && gCount > 0) sources.push({ name: "Google", rating: gRating, count: gCount });
  else if (googleRows.length) sources.push({ name: "Google", rating: googleRows.reduce((s, r) => s + Number(r.rating), 0) / googleRows.length, count: googleRows.length });
  const others = new Map<string, number[]>();
  for (const r of reviews) {
    const p = (r.platform ?? "").toLowerCase();
    if (p === "google" || !(Number(r.rating) > 0)) continue;
    const key = SOURCE_NAME[p] ?? (p ? p.charAt(0).toUpperCase() + p.slice(1) : "Direct");
    others.set(key, [...(others.get(key) ?? []), Number(r.rating)]);
  }
  others.forEach((list, name) => sources.push({ name, rating: list.reduce((s, x) => s + x, 0) / list.length, count: list.length }));
  const count = sources.reduce((s, x) => s + x.count, 0);
  if (!count) return null;
  const average = sources.reduce((s, x) => s + x.rating * x.count, 0) / count;
  return { average: Math.round(average * 10) / 10, count, sources: sources.map((s) => ({ ...s, rating: Math.round(s.rating * 10) / 10 })) };
}

export async function siteView(biz: SiteBiz): Promise<SiteView> {
  // Every part of the site is read, or the view fails: a section is never shown empty because its read failed.
  const [reviews, offers, news, events, pages, media] = await Promise.all([
    getReviewsByBusinessId(biz.id),
    liveOffers(biz.id),
    getLivePage(biz.id),
    getBusinessEventsByBusinessId(biz.id),
    pageRows(biz.id),
    getMediaAssetsByBusinessId(biz.id),
  ]) as [any[], any[], LivePageBlock[], any[], any[], any[]];
  const quotes = reviews
    .filter((r) => Number(r.rating) >= 4 && typeof r.reviewText === "string" && r.reviewText.trim().length >= 40)
    .sort((a, b) => String(b.reviewedAt ?? b.createdAt ?? "").localeCompare(String(a.reviewedAt ?? a.createdAt ?? "")))
    .slice(0, 3)
    .map((r) => ({
      name: str(r.reviewerName) || "A customer",
      rating: Number(r.rating),
      text: String(r.reviewText).replace(/\s+/g, " ").trim(), // parse-only: whitespace and line breaks
      source: SOURCE_NAME[String(r.platform ?? "").toLowerCase()] ?? "",
    }));
  // His own day (entities/hisDay.ts daySaidOf; the desk's ruling 11-02): with no time zone on file no day is known, so no event is left out as past.
  const today = (await (await import("./entities/hisDay")).daySaidOf(biz.id)) ?? "";
  // His own, never one he only sent in chat or one taken out of a document (the owner's yes, 10-25); a private one only by its public
  // copy already made (photoPublic.ts publicUrlIfMade: a visitor's read of his site never writes).
  const { publicUrlIfMade } = await import("./photoPublic");
  const own = media.filter((m) => m.uploadedVia !== "visitor" && m.uploadedVia !== "chat" && m.uploadedVia !== "code" && m.status === "ready");
  // His own photos, from the one picture maker (Improvement 5): brand kit, uploads, Google.
  const photos = Array.from(new Set(ownPictures(biz as never, own.filter((m) => m.kind === "photo").map((m) => publicUrlIfMade(m as never) ?? ""))
    .map(httpUrl).filter(Boolean)));
  const dateOf = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? "")).slice(0, 10);
  return {
    rating: ratingAcross(biz, reviews),
    quotes,
    offers: offers.map((o) => ({ title: str(o.title), description: str(o.description), until: niceDate(o.endsAt) })),
    news,
    events: events
      .filter((e) => dateOf(e.eventDate) >= today)
      .sort((a, b) => dateOf(a.eventDate).localeCompare(dateOf(b.eventDate)))
      .map((e) => ({ name: str(e.name), when: niceDate(e.eventDate), description: str(e.description) })),
    pages: pages
      .filter((p) => p.status === "published" && p.slug)
      .map((p) => ({ title: str(String(p.title ?? "").replace(/\s*[\u2014\u2013]\s*/g, ": ")), url: `${base()}/s/${p.slug}` })), // parse-only: dash characters to a colon for display
    photos,
    videos: own.filter((m) => m.kind === "video").map((m) => httpUrl(publicUrlIfMade(m as never) ?? "")).filter(Boolean),
    // A visitor's video review only once he said yes (ready), by its public copy made at his yes (siteRoutes.ts decideSiteVideoReview).
    videoReviews: media
      .filter((m) => m.uploadedVia === "visitor" && m.kind === "video" && m.status === "ready" && httpUrl(publicUrlIfMade(m as never) ?? ""))
      .map((m) => ({ url: httpUrl(publicUrlIfMade(m as never) ?? ""), caption: str(m.caption) })),
  };
}

/* ── The page ───────────────────────────────────────────────────────────────── */

/** The words used when nothing has been written yet: the page is never empty. */
export function defaultContent(biz: SiteBiz): SiteContent {
  const summary = str(biz.websiteSummary);
  return cleanContent({
    headline: biz.name ?? "",
    tagline: summary.split(/(?<=[.!?])\s/)[0] ?? "",
    about: summary,
    cta: biz.phone ? { kind: "call" } : biz.email ? { kind: "email" } : { kind: "chat" },
  });
}

const stars = (n: number) => "★★★★★".slice(0, Math.round(n)) + "☆☆☆☆☆".slice(0, 5 - Math.round(n));

/** The live part: rating, offers, news and events. Also served alone for the page's refresh. */
export function renderLivePart(view: SiteView): { rating: string; live: string } {
  const r = view.rating;
  const where = r ? (r.sources.length > 1 ? ` across ${r.sources.map((s) => s.name).join(", ")}` : r.sources[0] ? ` on ${r.sources[0].name}` : "") : "";
  const rating = r
    ? `<div class="rate"><span class="big">${esc(r.average.toFixed(1))}</span><span class="stars" aria-label="${esc(r.average.toFixed(1))} out of 5">${esc(stars(r.average))}</span><span class="muted">${esc(`${r.count} review${r.count === 1 ? "" : "s"}${where}`)}</span></div>`
    : "";
  const items: string[] = [
    ...view.offers.map((o) => `<article class="card news"><span class="tag">Offer</span><h3>${esc(o.title)}</h3>${o.description ? `<p>${esc(o.description)}</p>` : ""}${o.until ? `<p class="muted">Through ${esc(o.until)}</p>` : ""}</article>`),
    ...view.events.map((e) => `<article class="card news"><span class="tag">${esc(`Event${e.when ? ` · ${e.when}` : ""}`)}</span><h3>${esc(e.name)}</h3>${e.description ? `<p>${esc(e.description)}</p>` : ""}</article>`),
    ...view.news.map((b) => {
      const kind = b.kind === "offer" ? "Offer" : b.kind === "announcement" ? "Announcement" : "Update";
      const when = niceDate(b.publishedAt);
      return `<article class="card news"><span class="tag">${esc(when ? `${kind} · ${when}` : kind)}</span><h3>${esc(b.title)}</h3>${b.body && b.body !== b.title ? `<p>${esc(b.body)}</p>` : ""}</article>`;
    }),
  ];
  return { rating, live: items.length ? `<div class="grid3">${items.join("")}</div>` : "" };
}

const SOCIAL_LABEL: Record<SocialKey, string> = { instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", x: "X", youtube: "YouTube", tiktok: "TikTok", yelp: "Yelp", google: "Google" };

export function renderWebsite(
  biz: SiteBiz,
  content: SiteContent,
  view: SiteView,
  opts: { canonical: string; draft: boolean; chat: string; /** Pages of his site his trade serves (his listings): linked from here. */ links?: Array<{ label: string; url: string }> },
): string {
  const name = biz.name ?? "";
  const { primary, secondary } = resolveAccents(undefined, biz as never);
  // Photos placed inside a part or a section are shown there, not again at the top or among the rest.
  const placedInside = new Set<string>([
    ...PHOTO_BLOCKS.map((k) => content.blockPhotos?.[k] ?? ""),
    ...content.sections.map((s) => s.photo ?? ""),
  ].filter(Boolean));
  const hero = content.heroPhoto || view.photos.find((p) => !placedInside.has(p)) || "";
  const gallery = Array.from(new Set([
    ...(content.gallery ?? []),
    ...view.photos.filter((p) => !placedInside.has(p)),
  ]));
  const sidePhoto = (url: string | null | undefined, alt: string) => (url ? `<img class="side" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" />` : "");
  const widePhoto = (url: string | null | undefined, alt: string) => (url ? `<img class="wide" src="${esc(url)}" alt="${esc(alt)}" loading="lazy" />` : "");
  const liveBits = renderLivePart(view);
  const phoneHref = biz.phone ? `tel:${String(biz.phone).replace(/[^\d+]/g, "")}` : ""; // parse-only: phone digits
  const cta = content.cta?.kind === "call" && phoneHref
    ? `<a class="btn" href="${esc(phoneHref)}">${esc(content.cta.label || "Call us")}</a>`
    : content.cta?.kind === "email" && biz.email
      ? `<a class="btn" href="mailto:${esc(biz.email)}">${esc(content.cta.label || "Email us")}</a>`
      : `<button class="btn" data-open-chat>${esc(content.cta?.label || "Ask us anything")}</button>`;
  // The header's button stays one short word on a phone; the hero carries the full label.
  const ctaShort = content.cta?.kind === "call" && phoneHref
    ? `<a class="btn" href="${esc(phoneHref)}">Call</a>`
    : content.cta?.kind === "email" && biz.email
      ? `<a class="btn" href="mailto:${esc(biz.email)}">Email</a>`
      : `<button class="btn" data-open-chat>Ask</button>`;
  const hours = compactHours(biz.openingHours ?? []);
  const social = SOCIAL_KEYS.filter((k) => content.social?.[k]).map((k) => `<a href="${esc(content.social![k]!)}" target="_blank" rel="noopener noreferrer">${esc(SOCIAL_LABEL[k])}</a>`);
  const description = content.tagline || content.about || name;
  const schema = {
    "@context": "https://schema.org", "@type": schemaTypeFor(biz.industry), name, url: opts.canonical, description,
    ...(biz.address ? { address: biz.address } : {}),
    ...(biz.phone ? { telephone: biz.phone } : {}),
    ...(hero ? { image: hero } : {}),
    ...(view.rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: view.rating.average, reviewCount: view.rating.count, bestRating: 5 } } : {}),
  };
  const nav = [
    `<a href="#live"${liveBits.live ? "" : " hidden"} data-live-link>What's new</a>`,
    content.services.length ? `<a href="#services">What we do</a>` : "",
    ...(opts.links ?? []).map((l) => `<a href="${esc(l.url)}">${esc(l.label)}</a>`),
    `<a href="#reviews">Reviews</a>`,
    `<a href="#contact">Contact</a>`,
  ].filter(Boolean).join("");

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(content.headline && content.headline !== name ? `${name} | ${content.headline}` : name)}</title>
<meta name="description" content="${esc(description)}" />
${opts.draft ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="${esc(opts.canonical)}" />`}
<meta property="og:title" content="${esc(name)}" /><meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="website" /><meta property="og:url" content="${esc(opts.canonical)}" />
${hero ? `<meta property="og:image" content="${esc(hero)}" />` : ""}
<script type="application/ld+json">${jsonLd(schema)}</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--accent:${primary};--accent2:${secondary};--ink:#14161a;--muted:#5d636e;--line:#e7e4df;--bg:#faf8f5;--card:#fff}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
a{color:inherit}img,video{max-width:100%;display:block}[hidden]{display:none!important}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}
h1,h2,h3{font-family:Fraunces,Georgia,serif;font-weight:600;letter-spacing:-.015em;line-height:1.15;margin:0}
h2{font-size:clamp(1.7rem,3.2vw,2.4rem);margin-bottom:14px}h3{font-size:1.18rem;margin-bottom:6px}
p{margin:0 0 10px}.muted{color:var(--muted);font-size:.92rem}
.draftbar{background:#14161a;color:#fff;text-align:center;font-size:.85rem;padding:9px 16px}
header.nav{position:sticky;top:0;z-index:30;background:rgba(250,248,245,.9);backdrop-filter:saturate(1.4) blur(10px);-webkit-backdrop-filter:saturate(1.4) blur(10px);border-bottom:1px solid var(--line)}
header.nav .wrap{display:flex;align-items:center;gap:22px;height:62px}
header.nav b{font-family:Fraunces,Georgia,serif;font-size:1.15rem;margin-right:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
header.nav nav{display:flex;gap:18px;font-size:.92rem}header.nav nav a{text-decoration:none;color:var(--muted)}header.nav nav a:hover{color:var(--ink)}
header.nav .btn{padding:9px 18px;font-size:.88rem}
.btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 22px;background:var(--ink);color:#fff;font:600 .95rem Inter,sans-serif;text-decoration:none;cursor:pointer;transition:transform .15s,opacity .15s}
.btn:hover{transform:translateY(-1px);opacity:.92}.btn.ghost{background:transparent;color:inherit;border:1px solid currentColor}
.hero{position:relative;min-height:min(78vh,720px);display:flex;align-items:flex-end;color:#fff;background:#1c1f24 center/cover no-repeat}
.hero::before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,12,16,.15) 0%,rgba(10,12,16,.55) 55%,rgba(10,12,16,.85) 100%)}
.hero.plain{background:linear-gradient(135deg,var(--accent),var(--accent2));min-height:440px}.hero.plain::before{background:linear-gradient(180deg,transparent,rgba(10,12,16,.35))}
.hero .wrap{position:relative;padding-top:120px;padding-bottom:64px;width:100%}
.hero h1{font-size:clamp(2.4rem,6vw,4.4rem);max-width:15ch}
.hero .tag{font-size:clamp(1.05rem,1.8vw,1.3rem);max-width:46ch;opacity:.92;margin:16px 0 26px}
.hero .actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.hero .btn{background:#fff;color:#14161a}.hero .btn.ghost{background:transparent;color:#fff}
.rate{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}.rate .big{font-family:Fraunces,Georgia,serif;font-size:2.6rem;line-height:1}.rate .stars{color:#f5b301;font-size:1.25rem;letter-spacing:2px}
.hero .rate{margin-top:26px}.hero .rate .muted{color:rgba(255,255,255,.82)}
section{padding:84px 0;border-top:1px solid var(--line)}section.first{border-top:0}
.eyebrow{font-size:.78rem;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);font-weight:600;margin-bottom:10px}
.lead{font-size:1.15rem;color:var(--muted);max-width:62ch}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin-top:26px}
.card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:24px;box-shadow:0 1px 2px rgba(20,22,26,.04)}
.card p{color:var(--muted);font-size:.96rem}.news .tag{display:inline-block;font-size:.72rem;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--accent);margin-bottom:10px}
.chips{display:flex;flex-wrap:wrap;gap:10px;margin:20px 0 6px}.chip{border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 16px;font-size:.92rem}
blockquote{margin:0}.quote p{color:var(--ink);font-size:1.02rem}.quote .who{margin-top:14px;font-size:.88rem;color:var(--muted)}.quote .stars{color:#f5b301;letter-spacing:2px;margin-bottom:10px}
.sources{display:flex;flex-wrap:wrap;gap:22px;margin-top:10px}.sources div{font-size:.92rem;color:var(--muted)}.sources b{color:var(--ink)}
.split{display:grid;grid-template-columns:1.1fr 1fr;gap:44px;align-items:center}.side{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:18px}
.wide{width:100%;aspect-ratio:21/9;object-fit:cover;border-radius:18px;margin-top:26px}
.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-top:26px}.photos img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:14px}
.videos{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;margin-top:22px}.videos video{width:100%;border-radius:14px;background:#000}
.ask{background:var(--ink);color:#fff;border-radius:26px;padding:48px;display:grid;grid-template-columns:1.2fr 1fr;gap:30px;align-items:center}
.ask p{color:rgba(255,255,255,.75)}.ask form{display:flex;gap:10px;background:#fff;border-radius:999px;padding:6px}
.ask input{flex:1;border:0;outline:0;font:inherit;padding:10px 16px;border-radius:999px;color:var(--ink);min-width:0}.ask .btn{background:var(--accent)}
.contact{display:grid;grid-template-columns:1fr 1.2fr;gap:30px}.contact dl{margin:0}.contact dt{font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-top:16px}.contact dd{margin:4px 0 0}
.map{border:0;width:100%;height:100%;min-height:300px;border-radius:18px}
.links{display:flex;flex-wrap:wrap;gap:16px;margin-top:18px}.links a{color:var(--accent);font-weight:500;text-decoration:none}
.vr{margin-top:26px}.vr form{display:none;gap:12px;flex-direction:column;max-width:520px;margin-top:16px}.vr form.open{display:flex}
.vr input[type=text],.vr textarea{border:1px solid var(--line);border-radius:12px;padding:11px 14px;font:inherit;background:#fff}.vr label.small{font-size:.88rem;color:var(--muted);display:flex;gap:8px;align-items:flex-start}
.vr .note{font-size:.9rem;color:var(--muted)}
footer{padding:40px 0 60px;color:var(--muted);font-size:.88rem;border-top:1px solid var(--line)}
@media (max-width:760px){header.nav nav{display:none}.ask,.contact,.split{grid-template-columns:1fr}.split{gap:24px}.wide{aspect-ratio:16/9}.ask{padding:30px}section{padding:60px 0}.hero .wrap{padding-top:90px;padding-bottom:44px}}
#samfab{position:fixed;right:20px;bottom:20px;z-index:40;border:0;border-radius:999px;padding:14px 22px;background:var(--ink);color:#fff;font:600 .95rem Inter,sans-serif;cursor:pointer;box-shadow:0 10px 30px rgba(20,22,26,.28)}
#sampanel{position:fixed;right:20px;bottom:84px;z-index:41;width:min(380px,calc(100vw - 40px));height:min(520px,72vh);display:none;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:20px;box-shadow:0 24px 60px rgba(20,22,26,.25);overflow:hidden}
#sampanel.open{display:flex}.samhead{padding:14px 18px;background:var(--ink);color:#fff}.samhead b{display:block}.samhead span{font-size:.75rem;opacity:.75}
#samlog{flex:1;overflow-y:auto;padding:16px;display:flex;flex-direction:column;gap:8px}
.sammsg{max-width:85%;padding:10px 13px;border-radius:14px;font-size:.92rem;white-space:pre-wrap;word-break:break-word}.sammsg.u{align-self:flex-end;background:var(--ink);color:#fff}.sammsg.a{align-self:flex-start;background:#f2f0ec}.sammsg.o{background:#e6efff}
#samform{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line)}#samform input{flex:1;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font:inherit}
#samform button{border:0;border-radius:12px;padding:10px 16px;background:var(--ink);color:#fff;font:600 .9rem Inter,sans-serif;cursor:pointer}
</style></head>
<body>
${opts.draft ? `<div class="draftbar">Draft preview. Not live yet. It goes live with your yes.</div>` : ""}
<header class="nav"><div class="wrap"><b>${esc(name)}</b><nav>${nav}</nav>${ctaShort}</div></header>

<div class="hero${hero ? "" : " plain"}"${hero ? ` style="background-image:url('${esc(hero)}')"` : ""}><div class="wrap">
  <h1>${esc(content.headline || name)}</h1>
  ${content.tagline ? `<p class="tag">${esc(content.tagline)}</p>` : ""}
  <div class="actions">${cta}<a class="btn ghost" href="#reviews">Read reviews</a></div>
  <div id="rating">${liveBits.rating}</div>
</div></div>

<section id="live" class="first"${liveBits.live ? "" : " hidden"}><div class="wrap">
  <div class="eyebrow">What's new</div><h2>Happening now</h2>
  <div id="livebody">${liveBits.live}</div>
</div></section>

${content.about || content.blockPhotos?.about ? `<section id="about"><div class="wrap${content.blockPhotos?.about ? " split" : ""}"><div><div class="eyebrow">About</div><h2>${esc(name)}</h2>${content.about ? `<p class="lead">${esc(content.about)}</p>` : ""}</div>${sidePhoto(content.blockPhotos?.about, name)}</div></section>` : ""}

${content.services.length ? `<section id="services"><div class="wrap"><div class="eyebrow">What we do</div><h2>How we help</h2>
  ${widePhoto(content.blockPhotos?.services, name)}
  <div class="grid3">${content.services.map((s) => `<div class="card"><h3>${esc(s.name)}</h3>${s.detail ? `<p>${esc(s.detail)}</p>` : ""}</div>`).join("")}</div>
</div></section>` : ""}

${content.whyUs.length ? `<section id="why"><div class="wrap"><div class="eyebrow">Why us</div><h2>What makes us different</h2>
  ${widePhoto(content.blockPhotos?.whyUs, name)}
  <div class="grid3">${content.whyUs.map((s) => `<div class="card"><h3>${esc(s.title)}</h3>${s.detail ? `<p>${esc(s.detail)}</p>` : ""}</div>`).join("")}</div>
</div></section>` : ""}

${content.sections.map((s) => `<section><div class="wrap${s.photo ? " split" : ""}"><div><h2>${esc(s.title)}</h2>${s.body ? `<p class="lead">${esc(s.body)}</p>` : ""}</div>${sidePhoto(s.photo, s.title)}</div></section>`).join("\n")}

<section id="reviews"><div class="wrap">
  <div class="eyebrow">Reviews</div><h2>What people say</h2>
  ${view.rating ? `<div class="sources">${view.rating.sources.map((s) => `<div><b>${esc(s.rating.toFixed(1))} ★</b> ${esc(`${s.name} · ${s.count}`)}</div>`).join("")}</div>` : `<p class="muted">Be the first to leave a review.</p>`}
  ${content.praise.length ? `<div class="chips">${content.praise.map((p) => `<span class="chip">${esc(p)}</span>`).join("")}</div>` : ""}
  ${view.quotes.length ? `<div class="grid3">${view.quotes.map((q) => `<blockquote class="card quote"><div class="stars">${esc(stars(q.rating))}</div><p>${esc(q.text)}</p><div class="who">${esc(q.source ? `${q.name} · ${q.source}` : q.name)}</div></blockquote>`).join("")}</div>` : ""}
  ${view.videoReviews.length ? `<div class="videos">${view.videoReviews.map((v) => `<figure style="margin:0"><video src="${esc(v.url)}" controls preload="metadata" playsinline></video>${v.caption ? `<figcaption class="muted" style="margin-top:8px">${esc(v.caption)}</figcaption>` : ""}</figure>`).join("")}</div>` : ""}
  <div class="vr">
    <button class="btn ghost" type="button" data-vr>Leave a video review</button>
    <form id="vrform">
      <input type="text" name="name" maxlength="60" placeholder="Your name" required />
      <textarea name="words" maxlength="400" rows="2" placeholder="A few words (optional)"></textarea>
      <input type="file" name="video" accept="video/*" capture="user" required />
      <label class="small"><input type="checkbox" name="ok" required /> I agree this video may be shown on this page.</label>
      <button class="btn" type="submit">Send my video</button>
      <div class="note" id="vrnote">Up to 40 MB. It appears here once the team has seen it.</div>
    </form>
  </div>
</div></section>

${gallery.length > 1 || content.gallery?.length || view.videos.length ? `<section id="photos"><div class="wrap"><div class="eyebrow">Gallery</div><h2>Take a look</h2>
  ${gallery.length > 1 || content.gallery?.length ? `<div class="photos">${gallery.map((p) => `<img src="${esc(p)}" alt="${esc(name)}" loading="lazy" />`).join("")}</div>` : ""}
  ${view.videos.length ? `<div class="videos">${view.videos.map((v) => `<video src="${esc(v)}" controls preload="metadata" playsinline></video>`).join("")}</div>` : ""}
</div></section>` : ""}

<section id="ask"><div class="wrap"><div class="ask">
  <div><div class="eyebrow" style="color:#fff;opacity:.7">Ask us anything</div><h2>Questions? Get an answer now.</h2><p>${esc(`Our assistant answers from what we know about ${name}. A person follows up when it matters.`)}</p></div>
  <form id="askform"><input type="text" maxlength="400" placeholder="Ask about hours, prices, availability" aria-label="Your question" /><button class="btn" type="submit">Ask</button></form>
</div></div></section>

<section id="contact"><div class="wrap"><div class="contact">
  <div><div class="eyebrow">Contact</div><h2>Get in touch</h2>
    <dl>
      ${biz.address ? `<dt>Address</dt><dd>${esc(biz.address)}</dd>` : ""}
      ${biz.phone ? `<dt>Phone</dt><dd><a href="${esc(phoneHref)}">${esc(biz.phone)}</a></dd>` : ""}
      ${biz.email ? `<dt>Email</dt><dd><a href="mailto:${esc(biz.email)}">${esc(biz.email)}</a></dd>` : ""}
      ${hours ? `<dt>Hours</dt><dd>${esc(hours)}</dd>` : ""}
    </dl>
    ${social.length || view.pages.length ? `<div class="links">${social.join("")}${view.pages.map((p) => `<a href="${esc(p.url)}">${esc(p.title)}</a>`).join("")}</div>` : ""}
  </div>
  ${biz.address ? `<iframe class="map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Map" src="https://www.google.com/maps?q=${esc(encodeURIComponent(String(biz.address)))}&amp;output=embed"></iframe>` : ""}
</div></div></section>

<footer><div class="wrap">${esc(name)} · Powered by Cram</div></footer>
${opts.chat}
<script>
(function () {
  var bizId = ${jsonLd(biz.id)};
  // The chat: the main button, the Ask form and the bubble all open the same assistant.
  function openChat(text) {
    var panel = document.getElementById('sampanel'), fab = document.getElementById('samfab');
    if (!panel) return;
    if (!panel.classList.contains('open') && fab) fab.click();
    if (text) {
      var f = document.getElementById('samform'); var i = f && f.querySelector('input');
      if (i) { i.value = text; if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event('submit', { cancelable: true })); }
    }
  }
  document.querySelectorAll('[data-open-chat]').forEach(function (b) { b.addEventListener('click', function () { openChat(''); }); });
  var ask = document.getElementById('askform');
  if (ask) ask.addEventListener('submit', function (e) { e.preventDefault(); var i = ask.querySelector('input'); var t = i.value.trim(); if (!t) return; i.value = ''; openChat(t); });
  // Live: offers, news, events and the rating refresh every minute without a reload.
  setInterval(function () {
    fetch('/p/' + bizId + '/live', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d) return;
      var lb = document.getElementById('livebody'), sec = document.getElementById('live'), rt = document.getElementById('rating'), ln = document.querySelector('[data-live-link]');
      if (lb && typeof d.live === 'string') { lb.innerHTML = d.live; if (sec) sec.hidden = !d.live; if (ln) ln.hidden = !d.live; }
      if (rt && typeof d.rating === 'string') rt.innerHTML = d.rating;
    }).catch(function () {});
  }, 60000);
  // Video reviews: recorded or chosen on the visitor's phone, held for the owner's yes.
  var vb = document.querySelector('[data-vr]'), vf = document.getElementById('vrform'), note = document.getElementById('vrnote');
  if (vb && vf) {
    vb.addEventListener('click', function () { vf.classList.toggle('open'); });
    vf.addEventListener('submit', function (e) {
      e.preventDefault();
      var file = vf.querySelector('input[type=file]').files[0];
      if (!file) return;
      if (file.size > 40 * 1024 * 1024) { note.textContent = 'That video is over 40 MB. A shorter one works best.'; return; }
      var btn = vf.querySelector('button[type=submit]'); btn.disabled = true; note.textContent = 'Sending...';
      var reader = new FileReader();
      reader.onload = function () {
        var b64 = String(reader.result).split(',')[1] || '';
        fetch('/api/site/' + bizId + '/video-review', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: vf.elements.name.value, text: vf.elements.words.value, mimeType: file.type || 'video/mp4', contentBase64: b64 })
        }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); }).then(function (x) {
          note.textContent = x.ok ? 'Thank you. It will appear here once the team has seen it.' : ((x.d && x.d.error) || 'That did not go through. Please try again.');
          if (x.ok) vf.reset();
        }).catch(function () { note.textContent = 'That did not go through. Please try again.'; }).finally(function () { btn.disabled = false; });
      };
      reader.readAsDataURL(file);
    });
  }
})();
</script>
</body></html>`;
}
