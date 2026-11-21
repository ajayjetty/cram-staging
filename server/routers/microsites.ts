import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getBusinessByUserId,
  getMicrositeById,
  getBusinessEventsByBusinessId,
  updateBusinessEvent,
  insertFeedItem,
  getLeadsByBusinessId,
  getLeadsByMicrosite,
  getReviewsByBusinessId,
} from "../db";
import { pageRows } from "../pages";
import { liveOffers } from "../offers";
import { invokeLLM } from "../_core/llm";
import { ENV } from "../_core/env";
import { soft } from "../_core/soft";
import { buildBusinessContext, buildOffersContext, extractJsonObject } from "../businessContext";
import { resolveVertical } from "../verticals";
import {
  availableSectionTypes,
  buildSectionContract,
  coerceSection,
  groundSections,
  leadWithTopicProse,
  type MicrositeSection,
  type SectionFacts,
} from "../micrositeSections";
import { normalizePaletteKey } from "../micrositePalettes";
import { detailsForPrompt, type MicrositeDetails } from "../micrositeDetails";
import { FAIR_HOUSING_RULES } from "../fairHousing";
import { LANDING_KINDS, PAGE, PAGE_DETAIL_FIELDS, type PageKind } from "../entities/horizontal/page";
import { changePage, makePage, pageDetails, pageWires, publishPage, unpublishPage, withdrawPage } from "../pages";
import type { SiteGrowthState } from "../siteGrowth";
import { pickFields } from "../entities/defineEntity";
import { RefusedWrite, type Written } from "../entities/store";
import { withoutEmDashesAt } from "../../shared/noDashes";
import { atWords, digitsBeyond, fillSlots, PostRefused, type FigureSlot } from "../postFigures";

/** The page's words the writer composes (micrositeSections.ts): a review's quote, a name and a price on file are not among them. */
const PAGE_WORDS: ReadonlySet<string> = new Set(["heroHeadline", "heroSubhead", "metaDescription", "ctaText", "heading", "body", "title", "description", "q", "a", "note"]);

// `post` is the weekly blog's page type (server/goalActions/blog.ts, catalog row 18): one
// customer question answered plainly, on its own crawlable page. The list is the page contract's (PAGE_KINDS).
export const TEMPLATES = [...LANDING_KINDS, "post"] as const;

/** What a `post` may be made of, and the order: the answer, the questions around it, where to find us. */
export const POST_SECTION_TYPES = new Set<string>(["rich_text", "faq", "map_hours", "cta_banner"]);
export const POST_SKELETON = ["rich_text", "faq", "map_hours"];

async function requireBiz(userId: number) {
  const biz = await getBusinessByUserId(userId);
  if (!biz) throw new TRPCError({ code: "BAD_REQUEST", message: "Finish onboarding first." });
  return biz;
}

/**
 * The wire shape of a details edit (the page screen): the page contract's own fields for the facts it states, each
 * optional and nullable: ABSENT means "leave it alone" and `null` means "clear it". The store checks every value (a day a
 * real day, a cap a whole number, a link http or https, the last day on or after the first).
 */
const DETAIL_EDIT_FIELDS = PAGE_DETAIL_FIELDS;
const detailsPatchSchema = z.object(Object.fromEntries(Object.entries(pickFields(PAGE.updateShape, DETAIL_EDIT_FIELDS)).map(([k, v]) => [k, (v as z.ZodTypeAny).nullable()])));

/** A store's refusal on a screen: his words, as a bad request. */
function screenWritten(w: Written): Extract<Written, { ok: true }> {
  if (!w.ok) throw new TRPCError({ code: w.missing ? "NOT_FOUND" : "BAD_REQUEST", message: w.refused });
  return w;
}

/** Non-video brand photos, the pool a `gallery` section draws from. Mirrors the
 *  renderer, which uses the first photo as the hero and galleries the rest. */
function galleryPool(biz: any): string[] {
  const media: string[] = Array.isArray(biz.brandPhotoUrls) ? biz.brandPhotoUrls.filter(Boolean) : [];
  // parse-only: file name / extension / MIME
  return media.filter((m) => !/\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(m));
}

/**
 * Everything we can PROVE about this business.
 *
 * This is the anti-fabrication input: `groundSections` uses it to overwrite
 * model-authored testimonials/events with real records, to verify every price against
 * the business's own words, and to drop any section we can't back up. Fail-soft per
 * source, a stuttering table must degrade one section, never the whole generation.
 */
async function collectFacts(biz: any, topicText: string): Promise<{ facts: SectionFacts; offers: Awaited<ReturnType<typeof liveOffers>> }> {
  const [offers, reviews, events] = await Promise.all([
    soft(liveOffers(biz.id), [], "microsite:offers"),
    soft(getReviewsByBusinessId(biz.id), [], "microsite:reviews"),
    soft(getBusinessEventsByBusinessId(biz.id), [], "microsite:events"),
  ]);

  // Whole, never cut mid-word (the desk's order 6, 10-13): a review quoted is the customer's whole words.
  // parse-only: whitespace / typography
  const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
  const hours: string[] = (biz.openingHours ?? []).filter((h: string) => h.trim());

  // Testimonials: verbatim happy reviews only. No reviews → no testimonial section.
  const quotes = [...reviews]
    .filter((r) => r.reviewText && r.rating != null && r.rating >= 4)
    .sort((a, b) => b.id - a.id)
    .slice(0, 3)
    .map((r) => ({
      quote: clean(r.reviewText),
      ...(r.reviewerName ? { attribution: clean(r.reviewerName) } : {}),
      ...(r.rating ? { rating: r.rating } : {}),
    }));

  // Stats: only metrics we actually hold. Never "500+ happy customers".
  const stats: Array<{ value: string; label: string }> = [];
  if (biz.googleRating) stats.push({ value: `${clean(biz.googleRating)}★`, label: "Google rating" });
  if (biz.googleReviewCount > 0) stats.push({ value: String(biz.googleReviewCount), label: "Google reviews" });

  // Schedule: real, still-upcoming event rows.
  const cutoff = Date.now() - 86_400_000; // yesterday — today's event is still "upcoming"
  const upcoming = events
    .filter((e) => e.eventDate && new Date(e.eventDate).getTime() >= cutoff)
    .sort((a, b) => new Date(a.eventDate!).getTime() - new Date(b.eventDate!).getTime())
    .map((e) => ({
      name: clean(e.name),
      when: new Date(e.eventDate!).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }),
      ...(e.description ? { description: clean(e.description) } : {}),
    }));

  // The corpus: the business's OWN words. A price or claim not traceable to this
  // text is an invention, and gets dropped.
  const corpus = [
    biz.knowledgeBase, biz.crewMemory, biz.websiteSummary, biz.brandStyleNotes,
    topicText,
    biz.address, hours.join(" "),
    offers.map((o) => [o.title, o.value, o.description].filter(Boolean).join(" ")).join("\n"),
    reviews.map((r) => r.reviewText).filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n");

  return {
    offers,
    facts: {
      corpus,
      quotes,
      stats,
      events: upcoming,
      // The renderer uses photo #1 as the hero, so a gallery needs at least two.
      hasPhotos: galleryPool(biz).length >= 2,
      hasLocation: !!biz.address || hours.length > 0,
    },
  };
}

/** What the Brand Kit already contributes to the page, so copy is written to match it. */
function buildBrandContext(biz: any): string {
  const bits: string[] = [];
  if (biz.brandColorPrimary) bits.push(`brand colors ${biz.brandColorPrimary}${biz.brandColorSecondary ? ` + ${biz.brandColorSecondary}` : ""}`);
  if (biz.logoUrl) bits.push("the business logo in the hero");
  const photos = galleryPool(biz).length;
  if (photos) bits.push(`${photos} real brand photo${photos === 1 ? "" : "s"}`);
  // parse-only: file name / extension / MIME
  if (Array.isArray(biz.brandPhotoUrls) && biz.brandPhotoUrls.some((m: string) => /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(m))) bits.push("a brand video playing behind the hero");
  if (biz.brandStyleNotes) bits.push(`the owner's style notes: "${String(biz.brandStyleNotes)}"`);
  if (!bits.length) return "";
  return `BRAND KIT (already applied to the page, write copy that suits this look; do not describe the imagery in words): ${bits.join("; ")}.`;
}

/** A post's words with each [[n]] filled from its figure; a slot that names no figure is refused as data. */
function fillPostSlots<T>(copy: T, slots: FigureSlot[]): T {
  const unknown = new Set<number>();
  const out = atWords(copy, PAGE_WORDS, (_k, s) => { const f = fillSlots(s, slots); f.unknown.forEach((n) => unknown.add(n)); return f.text; });
  if (unknown.size) throw new PostRefused({ refused: "unknown_slot", slots: Array.from(unknown) });
  return out;
}

// AI-generate the page content for a microsite.
//
// The model composes an ORDERED LIST OF TYPED SECTIONS (see micrositeSections.ts)
// rather than a flat card list, seeded by the vertical's `sectionSkeleton`, so a
// venue's page is structurally different from a dentist's. Everything it can emit is
// then grounded against real records, see `collectFacts` / `groundSections`.
async function generateContent(
  biz: any,
  templateType: string,
  title: string,
  topic?: string,
  targetKeyword?: string,
  given?: MicrositeDetails | null,
  /** A post's figures as slots and its length floor (desk 1fy item 9; postFigures.ts): figures only from his records. */
  post: { slots?: FigureSlot[]; lengthWords?: number } = {},
) {
  const topicText = [title, topic].filter(Boolean).join(", ");
  const { facts, offers: activeOffers } = await collectFacts(biz, topicText);
  const vertical = resolveVertical(biz);
  // A `post` (the weekly blog, server/goalActions/blog.ts) is an ARTICLE, not a sales page:
  // the answer, a short FAQ, where to find us. The vertical skeleton (services grid,
  // pricing, "why choose us") turned the first post into a landing page with a "Get
  // Started" button, which is not what "a post answering a customer question" means.
  const isPost = templateType === "post";
  // The page's HARD FACTS, the ONLY specifics this page may state. See micrositeDetails.ts.
  const details: MicrositeDetails = given ?? {};
  // Its own key figures and tables are facts on file: an answer that states one is grounded, and a page that has them
  // can carry questions about them (the owner's word, 10-12: lots of FAQs, written by the model, not stock lines).
  const figures = [
    ...(details.keyFacts ?? []).map((f) => `${f.label}: ${f.value}`),
    ...(details.tables ?? []).flatMap((t) => [t.heading, ...t.rows.map((r) => r.join(" "))]),
  ].join("\n");
  const figureQuestions = !!figures;
  if (figureQuestions) facts.corpus = [facts.corpus, figures].filter(Boolean).join("\n");
  const available = isPost
    ? availableSectionTypes(facts).filter((t) => POST_SECTION_TYPES.has(t))
    : availableSectionTypes(facts);
  const skeleton = isPost ? POST_SKELETON : vertical.sectionSkeleton;

  const factsBlock = [
    facts.quotes.length ? `- ${facts.quotes.length} real review(s) on file, a testimonial section will be filled with them.` : "",
    facts.events.length ? `- Real upcoming events: ${facts.events.map((e) => `${e.name} (${e.when})`).join("; ")}.` : "",
    facts.stats.length ? `- Verified stats: ${facts.stats.map((s) => `${s.value} ${s.label}`).join("; ")}.` : "",
    facts.hasPhotos ? "- Real brand photos are available for a gallery section." : "",
    facts.hasLocation ? "- Real address/opening hours are on file for a map & hours section." : "",
  ].filter(Boolean).join("\n");

  const prompt = `${isPost
    ? `Write a plain-language ARTICLE for this local business's website that answers the question in the title. It is a blog post, not a sales page: answer the question first, directly, in the business's own words from the context below; then what to expect and how to get in touch. No "why choose us" material, no services grid, no slogans. If the context does not state the answer, say what the business does state and nothing more. Write no digits in your own words: a figure is written only as its slot from FIGURE SLOTS below ([[1]], [[2]] ...), which code fills from the record.${post.lengthWords ? ` The article runs at least ${post.lengthWords} words, in as many rich_text sections as it needs.` : ""}

FIGURE SLOTS (data): ${JSON.stringify((post.slots ?? []).map((s) => ({ slot: `[[${s.n}]]`, of: s.of, field: s.field, onFile: s.said != null })))}`
    : `Write a high-converting, SEO-optimized landing page for this local business.`}

${buildBusinessContext(biz)}
${buildOffersContext(activeOffers as any)}
${buildBrandContext(biz)}

⚠️ THE BUSINESS CONTEXT ABOVE (knowledge base, crew memory, saved notes, past offers) IS
BACKGROUND ONLY. Use it for TONE, for what the business does, and for who it serves.
It is NOT a source of page specifics. Some of it is months out of date. You must NOT quote
anything from it as this page's price, offer, discount, deadline or availability.

THIS PAGE'S SPECIFICS: the allow-list:
${detailsForPrompt(details)}

ABSOLUTELY FORBIDDEN unless it appears in the allow-list directly above:
  - any money amount, price, "from £X", "starting at", "as low as", "for just", "% off",
    "free", "complimentary", or any discount
  - any date, month, weekday, time of day, deadline or duration
  - any soft version of the same claim: "this month", "this week", "today", "limited time",
    "limited availability", "book soon", "hurry", "while spaces last", "call for pricing",
    "spaces are limited", "ends soon"
  - any capacity or scarcity number ("only 6 spots left", "first 20 patients")
There is no exception for making the copy more persuasive. A page that states nothing about
price or timing is CORRECT and expected, the owner adds those afterwards and the page
updates itself.

THE PLACE AND THE OFFER ARE ONLY AS STATED. What kind of place or space it is, its use, its
condition or readiness ("move-in ready", "ready for immediate occupancy"), what a price or a
lease includes, its access, its neighbours and what is near it: only what the allow-list or
the records state, in their words. A name says nothing of what it names: a street called
Industrial Road is not an industrial space, and a lease type's name is not a list of what it
includes. When the facts do not say it, the page does not say it.

No em dashes and no en dashes as punctuation, anywhere: a comma, a colon or a full stop.

Page type: ${templateType}
Topic / focus: ${topicText}
Tone: ${biz.brandTone || "not on file"}
${factsBlock ? `\nREAL RECORDS WE HOLD (we insert these ourselves, do not write them yourself):\n${factsBlock}` : ""}

Write for BOTH Google SEO and AI-search (ChatGPT/Perplexity), clear, factual, locally specific, naturally uses the target keyword.

${buildSectionContract(skeleton, available, { figureQuestions })}

Return STRICT JSON only:
{
  "targetKeyword": "${targetKeyword || ""}" or a strong local keyword you choose,
  "metaDescription": "<=155 chars, compelling, includes location",
  "heroHeadline": "punchy H1",
  "heroSubhead": "one supporting sentence",
  "ctaText": "short button label",
  "sections": [ section objects from the catalog above, in the order you choose ]
}`;

  // A failed call throws its own error; a reply with no JSON says so. No page is made from
  // stand-in copy (the owner, 10-05).
  const resp = await invokeLLM({ factsOnly: true,
    messages: [
      { role: "system", content: FAIR_HOUSING_RULES },
      { role: "system", content: "You are an expert local-SEO copywriter who composes page LAYOUTS, not just copy. You never invent a fact. Output STRICT JSON only." },
      { role: "user", content: prompt },
    ],
  });
  const replyText = String(resp.choices[0]?.message?.content ?? "");
  const out = extractJsonObject(replyText) as any;
  if (!out || typeof out !== "object") {
    throw new Error(`The page was not written: the AI's reply had no JSON in it: ${replyText.slice(0, 300) || "(empty)"}`);
  }

  // Coerce → de-dupe → ground: a section of no known type that carries words is kept as a text section, so a model that
  // ignores the contract still yields a valid page instead of a blank one.
  const seen = new Set<string>();
  const coerced: MicrositeSection[] = [];
  for (const raw of Array.isArray(out.sections) ? out.sections : []) {
    const s = coerceSection(raw);
    if (!s) continue;
    if (s.type !== "rich_text") {
      if (seen.has(s.type)) continue;
      seen.add(s.type);
    }
    coerced.push(s);
  }
  const said = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const missing = [
    !said(out.heroHeadline) && "a headline",
    !said(out.metaDescription) && "a meta description",
    !said(out.targetKeyword) && !targetKeyword && "a target keyword",
    !isPost && !said(out.ctaText) && "a button label",
    !coerced.length && "sections",
  ].filter(Boolean);
  if (missing.length) throw new Error(`The page was not written: the AI's reply left out ${missing.join(", ")}.`);
  // WHOLE, NEVER CUT MID-WORD (the desk's order 6, 10-13): every word as written goes on the page. A line longer than
  // its column can hold is not cut to fit: the page is not written, and why is said.
  const copy = {
    targetKeyword: said(out.targetKeyword) || targetKeyword || "",
    metaDescription: said(out.metaDescription),
    heroHeadline: said(out.heroHeadline),
    heroSubhead: said(out.heroSubhead),
    // An article's button asks a question, it does not "Get Started".
    ctaText: isPost ? /* rule4-ok: the page button's words when none are set, not a record's value */ details.ctaLabel || "Ask us" : said(out.ctaText),
    sections: coerced,
  };
  const tooLong = [copy.targetKeyword.length > 255 && `the search phrase is ${copy.targetKeyword.length} characters, more than 255`, copy.ctaText.length > 120 && `the button label is ${copy.ctaText.length} characters, more than 120`].filter(Boolean);
  if (tooLong.length) throw new Error(`The page was not written: ${tooLong.join(" and ")}. Nothing is cut to fit.`);

  // The page has to say what it IS before it says why the business is good. Enforced here
  // rather than trusted to the prompt, see leadWithTopicProse.
  const ordered = leadWithTopicProse(copy.sections);
  if (!ordered.some((s) => s.type === "rich_text")) {
    // Not recoverable from here: writing the description ourselves would mean inventing it.
    // Visible in dev stdout so a page that ships without one is noticed, not silently normal.
    console.warn(`[microsites.generateContent] no topic description for "${title}", page will read as generic.`);
  }
  // A POST'S FIGURES ONLY FROM HIS RECORDS (desk 1fy item 9): a digit the writer added beyond his own words and the slots is refused as
  // data and nothing is saved; each slot is filled from its record (postFigures.ts). His own words for this post are the topic text.
  if (isPost) {
    const where: string[] = [];
    atWords({ ...copy, sections: ordered }, PAGE_WORDS, (k, s) => { const d = digitsBeyond(s, topicText); if (d.length) where.push(`${k}: ${d.join(", ")}`); return s; });
    if (where.length) throw new PostRefused({ refused: "figure_in_words", where });
  }
  const filled = isPost ? fillPostSlots({ ...copy, sections: ordered }, post.slots ?? []) : { ...copy, sections: ordered };
  Object.assign(copy, filled);
  const sections = groundSections(filled.sections, facts);
  if (!sections.length) throw new Error("The page was not written: none of the AI's sections could be kept against the records we hold.");
  // NO EM DASH ON THE PAGE (pass 2, N11: page #291's heading read "282 Foundry Road, Suite 100C — San Carlos"): every word
  // the writer gave goes through the one rule for what the owner and his readers see (shared/noDashes.ts): a dash between words
  // is a comma, a title's first dash its colon. The facts he gave are not touched.
  return { ...withoutEmDashesAt({ ...copy, sections }, PAGE_WORDS), details };
}

// Core generator, shared by the tRPC procedure AND the dashboard orchestrator, so
// "make a landing page for our grand opening" produces the same draft the Microsites
// button does. Writes the page through its store (server/pages.ts) + a feed card with a deep-link button.

/** The generated words as the page's facts (the contract's names). Pure. */
function wordsOf(content: Awaited<ReturnType<typeof generateContent>>) {
  return {
    targetKeyword: content.targetKeyword, metaDescription: content.metaDescription,
    heroHeadline: content.heroHeadline, heroSubhead: content.heroSubhead, ctaText: content.ctaText,
    sections: content.sections,
  };
}

/** A page's look, colour and his photos, put on the sections just written, before the page is made (one write). */
async function dressed(businessId: number, sections: MicrositeSection[], dress?: { look?: unknown; accent?: unknown; mediaIds?: unknown }) {
  if (!dress) return { sections, look: null, accent: null, lines: [] as string[] };
  const { pageWithLook } = await import("../pageLook");
  const d = await pageWithLook(businessId, { sections, look: null, accent: null }, dress);
  return { sections: d.sections, look: d.look, accent: d.accent, lines: d.lines };
}

/**
 * The same page, WRITTEN BUT NOT LIVE.
 *
 * `generateMicrosite` below publishes the moment it runs, which is right for a landing
 * page the owner asked to be put up and wrong for a blog post they asked to READ first.
 * "Draft a blog about X" had no home: the only blog tool was band 3, so it stopped before
 * writing a word, and the model fell back to the landing-page tool, which then changed
 * nothing. The owner got a hold, not a draft.
 *
 * Status "draft". `/s/:slug` reads through `getPublishedMicrositeBySlug`, so a draft has
 * no public URL until it is published. No feed row is written: nothing happened that the
 * owner did not just watch happen.
 */
export async function draftMicrosite(
  biz: any,
  templateType: (typeof TEMPLATES)[number],
  title: string,
  topic?: string,
  post: { slots?: FigureSlot[]; lengthWords?: number } = {},
) {
  const content = await generateContent(biz, templateType, title, topic, undefined, undefined, post);
  return {
    site: await makePage(biz.id, {
      templateType, title, slugBase: `${biz.name}-${title}`, ...wordsOf(content), details: content.details, status: "draft",
    }, { op: "draft" }),
    content,
  };
}

export async function generateMicrosite(
  biz: any,
  templateType: (typeof TEMPLATES)[number],
  title: string,
  topic?: string,             // free-text focus the owner gave (the manual "Extra details" box)
  details?: MicrositeDetails, // HARD FACTS: the only specifics the page may state
  /**
   * DRAFT FIRST (Bug 106, the owner's Bug 53 rule; rule 6, the desk 10-17): every page made here is a draft; its link
   * opens only for the owner until "publish it" (publish_content, held for his yes). `dress`: the look, colour and photos he
   * named, put on in the same write; `eventId` / `dealId`: the event and the deal it is for.
   */
  opts: { dress?: { look?: unknown; accent?: unknown; mediaIds?: unknown }; eventId?: number | null; dealId?: number | null; said?: string } = {},
) {
  const content = await generateContent(biz, templateType, title, topic, undefined, details);
  const look = await dressed(biz.id, content.sections, opts.dress);
  const site = await makePage(biz.id, {
    templateType, title, slugBase: `${biz.name}-${title}`, ...wordsOf(content),
    sections: look.sections, look: look.look, accent: look.accent,
    eventId: opts.eventId ?? null, dealId: opts.dealId ?? null,
    // Always a draft (rule 6; the desk, 10-17): a page the chat or the crew makes goes public only through the publish door, on his yes.
    details: content.details, status: "draft",
  }, { said: opts.said });
  try {
    await insertFeedItem({
      businessId: biz.id, feedType: "briefing", agentType: "microsites",
      // No raw address in the line (the screen pass, 10-13: Today showed it whole); it opens from "Open the page".
      content: `🌐 Your new ${templateType === "post" ? "post" : "landing page"} "${title}" is a draft: only you can open it until it is published.`,
      // Deep-link to THIS page's editor, not the bare list, `/microsites` dropped the
      // owner on the index with the new page un-highlighted, which read as "the link
      // doesn't work". The Microsites page already handles `?focus=<id>&edit=1`.
      metadata: { link: `/microsites?focus=${site.id}&edit=1`, cta: "Review page", open: { label: "Open the page", url: `${ENV.appUrl}/s/${site.slug}` } },
    } as any);
  } catch { /* non-fatal */ }
  return Object.assign(site, { lookLines: look.lines });
}

/**
 * The AI-website draft, the birth entry point for server/siteGrowth.ts.
 *
 * Same generation path as generateMicrosite, with two deliberate differences: the row
 * is born status "DRAFT" (nothing reaches the public without the owner's yes through
 * the existing publish gate), and no feed card is written here, the growth engine
 * writes its own, with the growth state attached. templateType "home" marks it as THE
 * business site, distinct from event/seasonal landing pages; one per business, ever
 * (siteGrowth.ensureSiteDraft enforces that by existence).
 */
export const HOME_TEMPLATE_TYPE: PageKind = "home";

export async function draftBusinessSite(biz: any, growth?: SiteGrowthState) {
  const content = await generateContent(
    biz,
    HOME_TEMPLATE_TYPE,
    biz.name,
    "The business's own website: who they are, what they offer, and how to reach them.",
    undefined,
    {}, // no owner-stated specifics yet, the page states none, which is the safe default
  );
  return makePage(biz.id, {
    templateType: HOME_TEMPLATE_TYPE, title: biz.name, slugBase: biz.name, ...wordsOf(content), details: content.details, growth: growth ?? null, status: "draft",
  }, { op: "draft" });
}

/** One page as the screens read it, its key figures and tables from their rows (pages.ts pageWires). */
async function wire<T extends Record<string, unknown> & { id: number }>(businessId: number, site: T) {
  return (await pageWires(businessId, [site]))[0];
}

/** A page of this account, or NOT_FOUND (not FORBIDDEN, so ids can't be probed). */
async function requireOwnSite(userId: number, id: number) {
  const biz = await requireBiz(userId);
  const site = await getMicrositeById(biz.id, id);
  if (!site || site.businessId !== biz.id) throw new TRPCError({ code: "NOT_FOUND" });
  return { biz, site };
}

/** A refusal thrown by a maker (RefusedWrite) as the screen's bad request, in his words. */
async function onScreen<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); }
  catch (e) { if (e instanceof RefusedWrite) throw new TRPCError({ code: "BAD_REQUEST", message: e.words }); throw e; }
}

export const micrositesRouter = router({
  list: protectedProcedure.query(async ({ ctx }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const [sites, allLeads] = await Promise.all([
      pageRows(biz.id),
      getLeadsByBusinessId(biz.id),
    ]);
    // Attach a form-response count per microsite so the card can badge it.
    const counts: Record<number, number> = {};
    for (const l of allLeads) if (l.micrositeId != null) counts[l.micrositeId] = (counts[l.micrositeId] ?? 0) + 1;
    return (await pageWires(biz.id, sites)).map((s) => ({ ...s, leadCount: counts[s.id] ?? 0 }));
  }),

  get: protectedProcedure.input(z.object({ id: z.number() })).query(async ({ ctx, input }) => {
    const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
    return wire(biz.id, site);
  }),

  // Form responses (leads) captured by one of the owner's microsites.
  leads: protectedProcedure.input(z.object({ micrositeId: z.number() })).query(async ({ ctx, input }) => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    return getLeadsByMicrosite(biz.id, input.micrositeId);
  }),

  create: protectedProcedure
    .input(z.object({
      templateType: z.enum(TEMPLATES).default("event"),
      title: z.string().min(1),
      topic: z.string().optional(),
      targetKeyword: z.string().optional(),
      eventId: z.number().optional(),
      // The page's hard facts, if the owner already has them. Omit and the page simply
      // states no price or date, which is the safe default, not a degraded one.
      details: detailsPatchSchema.optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const biz = await requireBiz(ctx.user.id);
      const details = Object.fromEntries(Object.entries(input.details ?? {}).filter(([, v]) => v != null)) as MicrositeDetails;
      const content = await generateContent(biz, input.templateType, input.title, input.topic, input.targetKeyword, details);
      // His press on the screen is his yes: the page is made public.
      const site = await onScreen(() => makePage(biz.id, {
        templateType: input.templateType, title: input.title, slugBase: `${biz.name}-${input.title}`, ...wordsOf(content),
        eventId: input.eventId ?? null, details: content.details, status: "published",
      }));
      return wire(biz.id, site);
    }),

  /**
   * Edit the page's HARD FACTS. No LLM, ever.
   *
   * This is the mutation that makes a page dynamic without making it risky: changing the
   * date or the price re-renders the page deterministically from this record, so an edit
   * cannot introduce a new hallucination the way a regenerate could.
   *
   * An omitted key is left alone, and an explicit `null` CLEARS the field, which is how an
   * owner takes a price back off a live page. One line on the record of changes per fact that moved.
   */
  updateDetails: protectedProcedure
    .input(z.object({ id: z.number(), patch: detailsPatchSchema }))
    .mutation(async ({ ctx, input }) => {
      const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
      const patch = Object.fromEntries(Object.entries(input.patch).filter(([, v]) => v !== undefined));
      if (!Object.keys(patch).length) return wire(biz.id, site);
      const w = screenWritten(await changePage(biz.id, site.id, patch, { op: "edit_details" }));
      return wire(biz.id, w.row as typeof site);
    }),

  /**
   * The page's colour preset. Its own mutation rather than a key in the facts, because
   * those are the page's allow-list handed to Claude, a palette named "Sunset" would read as a fact.
   * Instant and deterministic: no LLM, so changing colours can never alter a single word on the page.
   */
  setPalette: protectedProcedure
    .input(z.object({ id: z.number(), paletteKey: z.string().max(24) }))
    .mutation(async ({ ctx, input }) => {
      const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
      // Coerce to a known preset, an unknown key is the brand colours rather than reaching the renderer and painting something arbitrary.
      const paletteKey = normalizePaletteKey(input.paletteKey);
      const w = screenWritten(await changePage(biz.id, site.id, { paletteKey }, { op: "set_palette" }));
      return wire(biz.id, w.row as typeof site);
    }),

  /**
   * Direct owner edits to the PROSE. Also no LLM, what the owner typed is what ships.
   * An empty string clears a field; a blank title is ignored, since the row requires one.
   */
  updateCopy: protectedProcedure
    .input(z.object({
      id: z.number(),
      title: z.string().max(255).optional(),
      heroHeadline: z.string().optional(),
      heroSubhead: z.string().optional(),
      ctaText: z.string().max(120).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
      const patch: Record<string, unknown> = {};
      const title = input.title?.trim();
      if (title) patch.title = title;
      if (input.heroHeadline !== undefined) patch.heroHeadline = input.heroHeadline.trim() || site.title;
      if (input.heroSubhead !== undefined) patch.heroSubhead = input.heroSubhead.trim() || null;
      if (input.ctaText !== undefined) patch.ctaText = input.ctaText.trim() || null;
      if (!Object.keys(patch).length) return wire(biz.id, site);
      const w = screenWritten(await changePage(biz.id, site.id, patch, { op: "edit_copy" }));
      return wire(biz.id, w.row as typeof site);
    }),

  /**
   * Re-run the generator for an existing page, using its CURRENT facts as the allow-list.
   * Explicitly opt-in: it replaces the copy, so it is never something that happens to an
   * owner. The facts are the input, not the output, they come back untouched.
   */
  regenerate: protectedProcedure
    .input(z.object({ id: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
      const details = await pageDetails(biz.id, site);
      const content = await generateContent(
        biz, site.templateType, site.title, site.targetKeyword ?? undefined, site.targetKeyword ?? undefined, details,
      );
      const w = screenWritten(await changePage(biz.id, site.id, wordsOf(content), { op: "regenerate" }));
      return wire(biz.id, w.row as typeof site);
    }),

  // His press is his yes (rule 6): the page goes public.
  publish: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
    screenWritten(await publishPage(biz.id, site.id));
    return { ok: true, slug: site.slug };
  }),

  unpublish: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
    screenWritten(await unpublishPage(biz.id, site.id));
    return { ok: true };
  }),

  // Withdrawn, never deleted (rule 5): its address stops answering and it leaves every list; "undo" brings it back.
  remove: protectedProcedure.input(z.object({ id: z.number() })).mutation(async ({ ctx, input }) => {
    const { biz, site } = await requireOwnSite(ctx.user.id, input.id);
    screenWritten(await withdrawPage(biz.id, site.id));
    return { ok: true };
  }),

  // Cross-module: turn an existing event into a microsite.
  generateFromEvent: protectedProcedure.input(z.object({ eventId: z.number() })).mutation(async ({ ctx, input }) => {
    const biz = await requireBiz(ctx.user.id);
    const event = (await getBusinessEventsByBusinessId(biz.id)).find((e) => e.id === input.eventId);
    if (!event) throw new TRPCError({ code: "NOT_FOUND" });
    // The event row's date is an OWNER-ENTERED fact, so it seeds the page's allow-list:
    // this is the one generation path that legitimately starts with a date already known.
    const eventDate = event.eventDate ? new Date(event.eventDate) : null;
    const seed: MicrositeDetails = eventDate && !Number.isNaN(eventDate.getTime())
      ? { startDate: eventDate.toISOString().slice(0, 10) }
      : {};
    const content = await generateContent(biz, "event", event.name, event.description ?? undefined, undefined, seed);
    const site = await onScreen(() => makePage(biz.id, {
      templateType: "event", title: event.name, slugBase: `${biz.name}-${event.name}`, ...wordsOf(content),
      eventId: event.id, details: content.details, status: "published",
    }));
    await updateBusinessEvent(event.id, { micrositeId: site.id } as any);
    try { await insertFeedItem({ businessId: biz.id, feedType: "briefing", agentType: "microsites", content: `🌐 Your landing page for "${event.name}" is LIVE at ${ENV.appUrl}/s/${site.slug}. Give it a look and tweak or take it down anytime.`, metadata: { link: `/microsites?focus=${site.id}&edit=1`, cta: "Review page" } } as any); } catch { /* non-fatal */ }
    return wire(biz.id, site);
  }),
});
