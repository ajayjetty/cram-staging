/**
 * Typed microsite sections, the contract shared by the GENERATOR
 * (`server/routers/microsites.ts`) and the public RENDERER (`server/micrositePublic.ts`).
 *
 * WHY THIS EXISTS: every microsite used to be the SAME page with different copy -
 * the generator emitted a flat `[{heading, body}]` list and the renderer mapped each
 * entry to one identical card. A music venue, a dentist and a coworking space all got
 * the same shape. This module lets the AI compose an ORDERED LIST OF TYPED SECTIONS
 * chosen for THIS business, so the page is structurally unique per vertical/offer.
 *
 * THREE HARD RULES ENCODED HERE:
 *  1. **Typed, every one.** A page keeps its sections as a typed list in their own column
 *     (`microsites.sections`, the page's contract: entities/horizontal/page.ts), written
 *     only through its store. The old flat `[{heading, body}]` cards were copied there as
 *     `rich_text` once (scripts/copy-g3-8-1017.ts, G3.8); nothing reads the flat shape now.
 *  2. **No invented facts.** Anything a business could be sued or embarrassed over -
 *     testimonials, prices, stats, events, hours, is GROUNDED by `groundSections()`
 *     against real records. The model never gets to author them: quotes are overwritten
 *     with real reviews, events with real event rows, prices must have their digits
 *     present in the business's own text. Ungroundable section → dropped, not faked.
 *  3. **The vertical seeds the layout.** `server/verticals.ts` already ships a
 *     `sectionSkeleton` per vertical (coworking leads with amenities + pricing; a dentist
 *     with services + FAQ). We filter that skeleton to what this business can actually
 *     ground and hand it to the model as the suggested running order.
 */
import { z } from "zod";

// ─── The catalog ─────────────────────────────────────────────────────────────
// `lead_form` and `hero` are deliberately NOT here: the page always renders its own
// hero (from `heroHeadline`/`heroSubhead`) and its own `#register` form. Letting the
// model emit either would duplicate them and split lead capture across two forms.
export const SECTION_TYPES = [
  "rich_text",
  "feature_grid",
  "services_list",
  "pricing_tiers",
  "stats",
  "testimonial",
  "schedule",
  "faq",
  "gallery",
  "map_hours",
  "cta_banner",
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

/** Types the page renders itself, outside the section list. Silently dropped. */
export const RESERVED_SECTION_TYPES = new Set(["hero", "lead_form", "form", "register", "contact_form", "footer"]);

/** Near-misses the model (or a vertical skeleton) may use for a catalog type. */
const SECTION_ALIASES: Record<string, SectionType> = {
  amenities: "feature_grid", amenity: "feature_grid", features: "feature_grid", feature: "feature_grid",
  perks: "feature_grid", benefits: "feature_grid", why_us: "feature_grid",
  services: "services_list", service_list: "services_list", menu: "services_list", treatments: "services_list",
  pricing: "pricing_tiers", prices: "pricing_tiers", tiers: "pricing_tiers", plans: "pricing_tiers",
  membership: "pricing_tiers", memberships: "pricing_tiers",
  stat: "stats", numbers: "stats", by_the_numbers: "stats",
  testimonials: "testimonial", quotes: "testimonial", reviews: "testimonial", social_proof: "testimonial",
  events: "schedule", schedule_events: "schedule", event_schedule: "schedule", calendar: "schedule",
  upcoming: "schedule", lineup: "schedule",
  faqs: "faq", questions: "faq", faq_list: "faq",
  photos: "gallery", images: "gallery", photo_gallery: "gallery", media: "gallery",
  map: "map_hours", hours: "map_hours", location: "map_hours", visit: "map_hours",
  map_and_hours: "map_hours", find_us: "map_hours",
  cta: "cta_banner", call_to_action: "cta_banner", banner: "cta_banner",
  text: "rich_text", richtext: "rich_text", content: "rich_text", copy: "rich_text", about: "rich_text",
};

/** How many sections a generated page may hold. Biggest vertical skeleton is 8. */
export const MAX_GENERATED_SECTIONS = 8;
/** Below this much real text about the business we refuse to author services/FAQ/etc. */
export const MIN_CORPUS_CHARS = 40;

// ─── Types ───────────────────────────────────────────────────────────────────
export type RichTextSection = { type: "rich_text"; heading: string; body: string };
export type FeatureGridSection = { type: "feature_grid"; heading: string; items: Array<{ title: string; description?: string }> };
export type ServicesListSection = { type: "services_list"; heading: string; items: Array<{ name: string; description?: string; price?: string }> };
export type PricingTiersSection = { type: "pricing_tiers"; heading: string; tiers: Array<{ name: string; price?: string; cadence?: string; features: string[] }> };
export type StatsSection = { type: "stats"; heading?: string; stats: Array<{ value: string; label: string }> };
export type TestimonialSection = { type: "testimonial"; heading?: string; quotes: Array<{ quote: string; attribution?: string; rating?: number }> };
export type ScheduleSection = { type: "schedule"; heading: string; events: Array<{ name: string; when: string; description?: string }> };
export type FaqSection = { type: "faq"; heading?: string; items: Array<{ q: string; a: string }> };
/** `photos`: the page's own photos from his library (https, resolved when the page is made); none means the business's brand photos. */
export type GallerySection = { type: "gallery"; heading?: string; photos?: Array<{ url: string; caption?: string }> };
export type MapHoursSection = { type: "map_hours"; heading?: string; note?: string };
export type CtaBannerSection = { type: "cta_banner"; heading: string; body?: string; ctaText?: string };

export type MicrositeSection =
  | RichTextSection | FeatureGridSection | ServicesListSection | PricingTiersSection
  | StatsSection | TestimonialSection | ScheduleSection | FaqSection
  | GallerySection | MapHoursSection | CtaBannerSection;

// ─── Schema ──────────────────────────────────────────────────────────────────
// Validates the SHAPE. Tolerance (numbers→strings, trimming, clamping, dropping bad
// list items) happens in `coerceSection` BEFORE this runs, so the schema stays a
// readable statement of the contract rather than a pile of preprocessors.
export const micrositeSectionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rich_text"), heading: z.string(), body: z.string() }),
  z.object({
    type: z.literal("feature_grid"), heading: z.string(),
    items: z.array(z.object({ title: z.string().min(1), description: z.string().optional() })).min(1),
  }),
  z.object({
    type: z.literal("services_list"), heading: z.string(),
    items: z.array(z.object({ name: z.string().min(1), description: z.string().optional(), price: z.string().optional() })).min(1),
  }),
  z.object({
    type: z.literal("pricing_tiers"), heading: z.string(),
    tiers: z.array(z.object({
      name: z.string().min(1), price: z.string().optional(), cadence: z.string().optional(),
      features: z.array(z.string().min(1)),
    })).min(1),
  }),
  z.object({
    type: z.literal("stats"), heading: z.string().optional(),
    stats: z.array(z.object({ value: z.string().min(1), label: z.string().min(1) })).min(1),
  }),
  z.object({
    type: z.literal("testimonial"), heading: z.string().optional(),
    quotes: z.array(z.object({ quote: z.string().min(1), attribution: z.string().optional(), rating: z.number().optional() })).min(1),
  }),
  z.object({
    type: z.literal("schedule"), heading: z.string(),
    events: z.array(z.object({ name: z.string().min(1), when: z.string().min(1), description: z.string().optional() })).min(1),
  }),
  z.object({
    type: z.literal("faq"), heading: z.string().optional(),
    items: z.array(z.object({ q: z.string().min(1), a: z.string().min(1) })).min(1),
  }),
  z.object({ type: z.literal("gallery"), heading: z.string().optional(), photos: z.array(z.object({ url: z.string(), caption: z.string().optional() })).optional() }),
  z.object({ type: z.literal("map_hours"), heading: z.string().optional(), note: z.string().optional() }),
  z.object({ type: z.literal("cta_banner"), heading: z.string(), body: z.string().optional(), ctaText: z.string().optional() }),
]);

// ─── Tolerant coercion ───────────────────────────────────────────────────────
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Collapse whitespace, whole. Numbers/booleans are accepted (models emit `price: 250`). Whole, never cut mid-word (the desk's order 6, 10-13): a page shows the whole of what it says, or leaves the item off. */
function str(v: unknown): string {
  if (typeof v === "number" || typeof v === "boolean") v = String(v);
  if (typeof v !== "string") return "";
  // parse-only: whitespace / typography
  return v.replace(/\s+/g, " ").trim();
}
function optStr(v: unknown): string | undefined {
  const s = str(v);
  return s ? s : undefined;
}
function list(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
/** First non-empty value among several candidate keys, models rename fields freely. */
function pick(o: Record<string, unknown>, ...keys: string[]): unknown {
  for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return undefined;
}

/** Canonical type for a raw `type` string (handles aliases + "schedule/events"). */
export function canonicalSectionType(raw: unknown): SectionType | null {
  // parse-only: the typed section type, coerced to its enum key
  const key = String(raw ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!key) return null;
  // parse-only: a typed section type checked against the enum
  if ((SECTION_TYPES as readonly string[]).includes(key)) return key as SectionType;
  return SECTION_ALIASES[key] ?? null;
}

/**
 * Turn one entry the model wrote into a valid section, or null.
 * Never throws: bad list items are dropped, unknown types fall back to `rich_text`
 * when they carry a body, and empty payloads are dropped entirely.
 */
export function coerceSection(raw: unknown): MicrositeSection | null {
  if (!isObj(raw)) return null;

  // parse-only: the typed section type, coerced to its enum key
  const rawType = String(raw.type ?? "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (rawType && RESERVED_SECTION_TYPES.has(rawType)) return null;

  const heading = str(pick(raw, "heading", "title", "name"));
  const body = str(pick(raw, "body", "text", "content", "description"));
  const type = canonicalSectionType(rawType);
  // Unknown type → keep it only if it carries real copy. Heading-only is an empty card.
  if (!type) return body ? richText(heading, body) : null;

  let candidate: unknown;
  switch (type) {
    case "rich_text":
      return heading || body ? richText(heading, body) : null;
    case "feature_grid":
      candidate = {
        type, heading,
        items: list(pick(raw, "items", "features", "amenities", "tiles"))
          .filter(isObj)
          .map((i) => ({ title: str(pick(i, "title", "name", "heading", "label")), description: optStr(pick(i, "description", "body", "text")) }))
          .filter((i) => i.title),
      };
      break;
    case "services_list":
      candidate = {
        type, heading,
        items: list(pick(raw, "items", "services", "treatments"))
          .filter(isObj)
          .map((i) => ({ name: str(pick(i, "name", "title", "service")), description: optStr(pick(i, "description", "body", "text")), price: optStr(pick(i, "price", "cost", "from")) }))
          .filter((i) => i.name),
      };
      break;
    case "pricing_tiers":
      candidate = {
        type, heading,
        tiers: list(pick(raw, "tiers", "plans", "options", "items"))
          .filter(isObj)
          .map((t) => ({
            name: str(pick(t, "name", "title", "tier", "plan")),
            price: optStr(pick(t, "price", "cost", "amount")),
            cadence: optStr(pick(t, "cadence", "period", "interval", "per")),
            features: list(pick(t, "features", "includes", "perks", "items")).map((f) => (isObj(f) ? str(pick(f, "title", "name", "text")) : str(f))).filter(Boolean),
          }))
          .filter((t) => t.name),
      };
      break;
    case "stats":
      candidate = {
        type, heading: optStr(heading),
        stats: list(pick(raw, "stats", "items", "metrics"))
          .filter(isObj)
          .map((s) => ({ value: str(pick(s, "value", "number", "figure", "stat")), label: str(pick(s, "label", "title", "name", "caption")) }))
          .filter((s) => s.value && s.label),
      };
      break;
    case "testimonial":
      candidate = {
        type, heading: optStr(heading),
        quotes: list(pick(raw, "quotes", "items", "testimonials", "reviews"))
          .filter(isObj)
          .map((q) => {
            const rating = Number(pick(q, "rating", "stars", "score"));
            return {
              quote: str(pick(q, "quote", "text", "body", "review")),
              attribution: optStr(pick(q, "attribution", "author", "name", "by")),
              ...(Number.isFinite(rating) && rating > 0 ? { rating: Math.min(5, Math.round(rating)) } : {}),
            };
          })
          .filter((q) => q.quote),
      };
      break;
    case "schedule":
      candidate = {
        type, heading,
        events: list(pick(raw, "events", "items", "dates", "shows"))
          .filter(isObj)
          .map((e) => ({ name: str(pick(e, "name", "title", "event")), when: str(pick(e, "when", "date", "time", "datetime")), description: optStr(pick(e, "description", "body", "text")) }))
          .filter((e) => e.name && e.when),
      };
      break;
    case "faq":
      candidate = {
        type, heading: optStr(heading),
        items: list(pick(raw, "items", "questions", "faqs"))
          .filter(isObj)
          .map((i) => ({ q: str(pick(i, "q", "question", "title", "heading")), a: str(pick(i, "a", "answer", "body", "text")) }))
          .filter((i) => i.q && i.a),
      };
      break;
    case "gallery": {
      // His own photos, kept only as https addresses; anything else is dropped, never shown (server/pageDesign.ts).
      const photos = (Array.isArray((raw as { photos?: unknown }).photos) ? (raw as { photos: unknown[] }).photos : [])
        .map((p) => (p && typeof p === "object" ? p as { url?: unknown; caption?: unknown } : { url: p }))
        // parse-only: URL scheme
        .filter((p) => typeof p.url === "string" && p.url.trim().startsWith("https://"))
        .map((p) => ({ url: String(p.url).trim(), ...(typeof p.caption === "string" && p.caption.trim() ? { caption: p.caption.trim() } : {}) }));
      candidate = { type, heading: optStr(heading), ...(photos.length ? { photos } : {}) };
      break;
    }
    case "map_hours":
      candidate = { type, heading: optStr(heading), note: optStr(pick(raw, "note", "body", "text")) };
      break;
    case "cta_banner":
      candidate = { type, heading, body: optStr(body), ctaText: optStr(pick(raw, "ctaText", "cta", "buttonLabel", "button")) };
      break;
  }

  const parsed = micrositeSectionSchema.safeParse(candidate);
  if (parsed.success) return parsed.data as MicrositeSection;
  // A typed section whose payload didn't survive still has usable COPY, keep that as a
  // plain card rather than losing what the model wrote. But a heading with NO body is
  // not copy: it is the empty bordered card. The generator contract asks for bodiless
  // `testimonial`/`schedule` sections (SECTION_SPECS) which the schema rejects, so this
  // downgrade is exactly where "What Our Patients Say" with an empty <p> was born.
  return body ? richText(heading, body) : null;
}

function richText(heading: string, body: string): RichTextSection {
  return { type: "rich_text", heading, body };
}

// ─── Grounding: the anti-fabrication gate ────────────────────────────────────

export type SectionFacts = {
  /** Everything we actually KNOW about this business (knowledge base, crew memory,
   *  website summary, live offers, real review text, the owner-typed page topic).
   *  Fact-heavy sections are gated on this, and prices are verified against it. */
  corpus: string;
  /** Verbatim real reviews, the ONLY legal source of a testimonial quote. */
  quotes: Array<{ quote: string; attribution?: string; rating?: number }>;
  /** Real metrics (Google rating / review count), the only pre-approved stats. */
  stats: Array<{ value: string; label: string }>;
  /** Real rows from `businessEvents`, the only legal source of a schedule. */
  events: Array<{ name: string; when: string; description?: string }>;
  /** Brand kit has photos to fill a gallery. */
  hasPhotos: boolean;
  /** We have an address and/or opening hours to fill a map_hours section. */
  hasLocation: boolean;
};

/** Enough real text about this business to let the model describe what it offers. */
export function hasKnowledge(corpus: string): boolean {
  return corpus.trim().length >= MIN_CORPUS_CHARS;
}

/**
 * A price is allowed only when every number in it already appears in the business's
 * own text. "$250/mo" needs "250" in the corpus; "Free" or "Call for pricing" carry no
 * number to fabricate and pass. This is what stops the model inventing a rate card.
 */
export function isPriceGrounded(price: string | undefined, corpus: string): boolean {
  if (!price) return true;
  // parse-only: figures in a price: every figure must be copied from his own text, no word read
  const runs = (price.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((d) => d.replace(/,/g, ""));
  if (!runs.length) return true;
  // parse-only: thousands commas, for the copied-figure check
  const hay = corpus.replace(/,/g, "");
  // parse-only: copied-figure check, digits only
  return runs.every((r) => hay.includes(r));
}

/**
 * THE emptiness rule, one predicate, every type, no per-type special cases anywhere else.
 *
 * A section is a HEADING PLUS A PAYLOAD. Grounding can strip the payload (no real reviews
 * → no quotes), tolerant coercion can drop every list item, and `paidStrategy.createMagnet`
 * can join two absent creative fields into `body: ""`. In all of those cases the heading
 * survives on its own and the page renders a bordered card with nothing in it, the live
 * "What Our Patients Say" bug. A heading is a LABEL FOR content, never content itself.
 *
 * `gallery` and `map_hours` are deliberately NEVER empty by this rule: they carry no
 * payload of their own and are filled from render context (brand photos / the business's
 * real address and hours). Their emptiness is decided where that context exists -
 * `groundSections` (hasPhotos / hasLocation) and `renderSection` (ctx.photos / ctx.address).
 */
export function isSectionEmpty(s: MicrositeSection): boolean {
  switch (s.type) {
    case "rich_text": return !s.body.trim();
    case "feature_grid":
    case "services_list":
    case "faq": return !s.items.length;
    case "pricing_tiers": return !s.tiers.length;
    case "stats": return !s.stats.length;
    case "testimonial": return !s.quotes.length;
    case "schedule": return !s.events.length;
    // A CTA is its heading plus the button the page always renders; only a banner with
    // neither heading nor body is genuinely nothing.
    case "cta_banner": return !s.heading.trim() && !(s.body ?? "").trim();
    case "gallery":
    case "map_hours": return false;
  }
}

/**
 * Enforce rule 2: replace model-authored facts with real records, and DROP any section
 * we cannot ground. Order is preserved, the model still chooses the layout, it just
 * doesn't get to make things up.
 *
 * Every arm below is individually careful not to emit a payload-less section, but that
 * care is per-type and therefore one future `case` away from regressing. The final
 * `isSectionEmpty` filter makes it structural: whatever an arm does, a section that
 * ends up with an empty payload never leaves this function.
 */
export function groundSections(sections: MicrositeSection[], facts: SectionFacts): MicrositeSection[] {
  const knows = hasKnowledge(facts.corpus);
  const out: MicrositeSection[] = [];

  for (const s of sections) {
    switch (s.type) {
      case "testimonial": {
        // Never the model's words: real reviews or no section at all.
        if (!facts.quotes.length) break;
        out.push({ ...s, quotes: facts.quotes });
        break;
      }
      case "schedule": {
        if (!facts.events.length) break;
        out.push({ ...s, events: facts.events });
        break;
      }
      case "stats": {
        const verified = s.stats.filter((st) => isPriceGrounded(st.value, facts.corpus));
        // resolver-ok: a website stat's label deduplicated for display, not a record
        const merged = [...facts.stats, ...verified.filter((v) => !facts.stats.some((f) => f.label.toLowerCase() === v.label.toLowerCase()))];
        if (merged.length) out.push({ ...s, stats: merged });
        break;
      }
      case "pricing_tiers": {
        const tiers = s.tiers.filter((t) => isPriceGrounded(t.price, facts.corpus));
        // A pricing table with no verifiable price is decoration at best, a lie at worst.
        if (!tiers.some((t) => t.price)) break;
        out.push({ ...s, tiers });
        break;
      }
      case "services_list": {
        if (!knows) break;
        const items = s.items.map((i) => (isPriceGrounded(i.price, facts.corpus) ? i : { ...i, price: undefined }));
        out.push({ ...s, items });
        break;
      }
      case "feature_grid": {
        if (!knows) break;
        out.push(s);
        break;
      }
      case "faq": {
        if (!knows) break;
        // A QUESTION WHOSE ANSWER HOLDS A FIGURE NOT IN HIS OWN TEXT IS LEFT OUT (the owner's word, 10-11 night: a FAQ
        // only from facts on file; a question with no answer on file is left out, never made up). The same check
        // a price gets: every figure in it must be in what he has told us.
        const items = s.items.filter((i) => isPriceGrounded(i.q, facts.corpus) && isPriceGrounded(i.a, facts.corpus));
        if (items.length) out.push({ ...s, items });
        break;
      }
      case "gallery": {
        // The page's own photos (his, chosen when it was made) need no brand photos on file.
        if (facts.hasPhotos || (s.photos?.length ?? 0) > 0) out.push(s);
        break;
      }
      case "map_hours": {
        if (facts.hasLocation) out.push(s);
        break;
      }
      default:
        // rich_text / cta_banner: copy about the owner-supplied topic, always allowed.
        out.push(s);
    }
  }
  return out.filter((s) => !isSectionEmpty(s));
}

/** Which section types this business can actually fill without inventing anything. */
export function availableSectionTypes(facts: SectionFacts): SectionType[] {
  const knows = hasKnowledge(facts.corpus);
  const ok: SectionType[] = ["rich_text", "cta_banner"];
  if (knows) ok.push("feature_grid", "services_list", "faq");
  // Claude reads the context for a rate card; a tier whose price is not in the business's
  // own text is dropped by groundSections.
  if (knows) ok.push("pricing_tiers");
  if (facts.stats.length || knows) ok.push("stats");
  if (facts.quotes.length) ok.push("testimonial");
  if (facts.events.length) ok.push("schedule");
  if (facts.hasPhotos) ok.push("gallery");
  if (facts.hasLocation) ok.push("map_hours");
  return ok;
}

// ─── The JSON contract handed to the LLM ─────────────────────────────────────
const SECTION_SPECS: Record<SectionType, { shape: string; when: string }> = {
  rich_text: { shape: `{"type":"rich_text","heading":"...","body":"2-4 sentences"}`, when: "prose about the page topic" },
  feature_grid: { shape: `{"type":"feature_grid","heading":"...","items":[{"title":"...","description":"one line"}]}`, when: "3-6 amenities/features/reasons, short" },
  services_list: { shape: `{"type":"services_list","heading":"...","items":[{"name":"...","description":"one line","price":"optional"}]}`, when: "what the business actually offers" },
  pricing_tiers: { shape: `{"type":"pricing_tiers","heading":"...","tiers":[{"name":"...","price":"...","cadence":"per month","features":["...","..."]}]}`, when: "2-3 plans, ONLY with prices stated in the context" },
  stats: { shape: `{"type":"stats","heading":"optional","stats":[{"value":"4.8","label":"Google rating"}]}`, when: "2-4 real, verifiable numbers" },
  testimonial: { shape: `{"type":"testimonial","heading":"optional"}`, when: "social proof. We fill it from REAL reviews, write no quotes yourself" },
  schedule: { shape: `{"type":"schedule","heading":"..."}`, when: "upcoming dates. We fill it from REAL events, invent none" },
  faq: { shape: `{"type":"faq","heading":"optional","items":[{"q":"...","a":"1-3 sentences"}]}`, when: "3-5 questions answerable from the context" },
  gallery: { shape: `{"type":"gallery","heading":"optional"}`, when: "place the brand photos in the page flow" },
  map_hours: { shape: `{"type":"map_hours","heading":"optional","note":"optional one line"}`, when: "we fill address, map link and real opening hours" },
  cta_banner: { shape: `{"type":"cta_banner","heading":"...","body":"optional","ctaText":"short label"}`, when: "a mid-page nudge to the form" },
};

/**
 * Build the section half of the generator prompt: the allowed types with their exact
 * JSON shapes, the vertical's suggested running order, and the no-fabrication rules.
 *
 * `skeleton` comes from `resolveVertical(biz).sectionSkeleton`, it is filtered to the
 * types this business can ground, so the model is never nudged toward a section we'd
 * only have to throw away.
 */
/**
 * Put the page's own description first.
 *
 * The contract above ASKS for a leading `rich_text`; this makes the ordering true whether
 * or not the model complied, because the failure it prevents is the one an owner actually
 * sees: a page that opens by praising the business and never says what the page is for.
 *
 * Deliberately only REORDERS. If the model returned no prose at all we cannot write any -
 * inventing a description of an occasion we know nothing about is precisely the failure
 * the whole allow-list exists to stop. The caller logs that case instead.
 */
export function leadWithTopicProse(sections: MicrositeSection[]): MicrositeSection[] {
  const i = sections.findIndex((s) => s.type === "rich_text");
  if (i <= 0) return sections;
  return [sections[i], ...sections.slice(0, i), ...sections.slice(i + 1)];
}

/**
 * `figureQuestions`: the page has its own key figures or tables: the questions section also asks one question per figure (the desk, 10-12).
 */
export function buildSectionContract(skeleton: string[], available: SectionType[], opts: { figureQuestions?: boolean } = {}): string {
  const allow = available.length ? available : (["rich_text", "cta_banner"] as SectionType[]);
  const allowed = new Set(allow);
  const suggested = skeleton
    .map((s) => canonicalSectionType(s))
    .filter((t): t is SectionType => !!t && allowed.has(t))
    .filter((t, i, a) => a.indexOf(t) === i);

  return [
    `SECTIONS: compose the page from these types, in the order that sells THIS business best.`,
    `Allowed types (use only these; each at most once, except rich_text):`,
    ...allow.map((t) => `  ${SECTION_SPECS[t].shape}   // ${SECTION_SPECS[t].when}${t === "faq" && opts.figureQuestions ? "; also one question for each of the page's own figures, answered with that figure exactly as given" : ""}`),
    // The FIRST section is not a free choice. Every vertical skeleton opens with a section
    // about the BUSINESS (schedule, gallery, services), so a page built for a specific
    // occasion went hero → "Why Choose Us" and never once said what the occasion WAS.
    // A visitor who followed the link knew the title and the date and nothing else.
    `  - START with a "rich_text" that describes THIS PAGE'S TOPIC: what it is, who it is for,`,
    `    and what actually happens if the visitor turns up. Ordinary, concrete sentences.`,
    `    This section is REQUIRED and it comes FIRST: before any "why choose us" material.`,
    `    If you genuinely know nothing about the topic beyond its name, say what the visitor`,
    `    can expect from the business on the day; do NOT pad it, and do NOT invent a reason`,
    `    for the occasion, a partner, a guest, a line-up or a backstory nobody supplied.`,
    suggested.length
      ? `Suggested order for the REST of the page, for this kind of business (reorder or drop any that don't fit): ${suggested.join(" → ")}.`
      : `After it, lead with the section that answers "why should I care" fastest.`,
    `RULES:`,
    `  - Use ${Math.min(4, allow.length)}-${MAX_GENERATED_SECTIONS} sections. Vary the shape. This must NOT read like a generic template.`,
    `  - The page must read as being ABOUT its topic. Sections praising the business in`,
    `    general are support, never the substance.`,
    `  - NEVER invent facts. Every service, feature, price, number and answer must come from the business context above.`,
    `  - Omit a section rather than filling it with plausible-sounding guesses. A shorter honest page beats a padded one.`,
    `  - Do NOT write testimonials, reviews or event dates, emit the empty section and we insert the real records.`,
    `  - Do NOT emit a "hero" or a "lead_form": the page already renders both.`,
  ].join("\n");
}
