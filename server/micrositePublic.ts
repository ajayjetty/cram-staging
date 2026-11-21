import type { Express, Request, Response } from "express";
import { getPublishedMicrositeBySlug, getBusinessById, getBusinessByUserId, getMicrositeBySlug, getReviewsByBusinessId, insertLead, insertFeedItem } from "./db";
import { countPageView, pageFigures, pageView, type PageFigures } from "./pages";
import { verifyToken } from "./_core/auth";
import { COOKIE_NAME } from "../shared/const";
import { mirrorLeadToCrm } from "./goalActions/speedToLead";
import { aggregateRatingFor, schemaTypeFor } from "./schemaMarkup";
import { optionalRead, backgroundWriteFailed } from "./notRead";
import {
  isSectionEmpty,
  type MicrositeSection,
} from "./micrositeSections";
import { BRAND_PALETTE_KEY, normalizePaletteKey, resolveAccents } from "./micrositePalettes";
import { faqFromFacts, renderDesignedPage, type PageBlock, type PageFact, type PagePhoto } from "./pageDesign";
import {
  CURRENCY,
  formatDateRange,
  formatPrice,
  formatTimeRange,
  type MicrositeDetails,
} from "./micrositeDetails";

// Public, server-rendered microsite pages at /s/:slug, real HTML with meta +
// JSON-LD so crawlers index them, a strong design, and a WORKING registration /
// contact form that captures leads (POST /s/:slug/register).
//
// SECTIONS: the page body is composed from TYPED sections (see micrositeSections.ts)
// so a venue, a dentist and a coworking space get structurally different pages, not
// one template with different words. A page row is read as its types (server/pages.ts
// pageView): its sections, its look and colour, and the facts it states, each its own column.
//
// ⚠️ This page is PUBLIC and UNAUTHENTICATED. Every interpolated value must go
// through `esc()` (or `jsonLd()` inside a <script>). No exceptions.

export function esc(s: unknown): string {
  // parse-only: HTML escaping
  return String(s ?? "").replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string
  ));
}

/**
 * Serialize an object for a <script type="application/ld+json"> block.
 *
 * `JSON.stringify` does NOT escape `<`, so a business named `</script><script>…`
 * would break out of the script element and execute on a public page. HTML-escaping
 * the whole string instead would corrupt the JSON (`&quot;` is not a JSON quote), so
 * we escape the three characters that can start an HTML token as JSON `\uXXXX`
 * escapes, still valid JSON, decodes back to the original text, inert in HTML.
 */
export function jsonLd(value: unknown): string {
  // parse-only: HTML/JSON escaping
  return JSON.stringify(value).replace(/[<>&]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

// ─── Section rendering ───────────────────────────────────────────────────────
export type SectionRenderCtx = {
  bizName: string;
  address: string;
  phone: string;
  /** Google `weekday_text` lines, real hours only, never invented. */
  hours: string[];
  mapHref: string;
  /** Brand-kit photos available to a `gallery` section. */
  photos: string[];
  /** Label for the page's own lead form, reused by CTA sections. */
  formLabel: string;
  /** Where every CTA on the page points. Defaults to the built-in lead form (`#register`). */
  ctaHref?: string;
  /** Extra anchor attributes for an off-site CTA (target/rel). Empty for `#register`. */
  ctaAttrs?: string;
};

const band = (cls: string, inner: string) => `<section${cls ? ` class="${cls}"` : ""}><div class="wrap">${inner}</div></section>`;
const head = (h?: string) => (h ? `<h2 class="sech">${esc(h)}</h2>` : "");
const stars = (n?: number) => (n && n > 0 ? `<span class="stars">${"★".repeat(Math.min(5, Math.round(n)))}</span> ` : "");

/** One section → HTML. Returns "" when the section has nothing real to show. */
function renderSection(s: MicrositeSection, ctx: SectionRenderCtx): string {
  // THE emptiness gate, applied uniformly to every type before any markup is built.
  // Stored rows never pass through `groundSections` (only generation does), so a legacy
  // row or a paidStrategy magnet with a payload-less section arrives here directly -
  // this is the chokepoint EVERY published page goes through.
  if (isSectionEmpty(s)) return "";
  switch (s.type) {
    case "rich_text":
      // Original legacy markup, preserved exactly, old pages must not shift.
      return `<div class="card">${s.heading ? `<h2>${esc(s.heading)}</h2>` : ""}<p>${esc(s.body)}</p></div>`;

    case "feature_grid":
      return band("alt", head(s.heading) + `<div class="grid">${s.items.map((i) => (
        `<div class="tile"><h3>${esc(i.title)}</h3>${i.description ? `<p>${esc(i.description)}</p>` : ""}</div>`
      )).join("")}</div>`);

    case "services_list":
      return band("", head(s.heading) + `<ul class="svc">${s.items.map((i) => (
        `<li><b>${esc(i.name)}</b>${i.price ? `<em class="p">${esc(i.price)}</em>` : ""}${i.description ? `<span>${esc(i.description)}</span>` : ""}</li>`
      )).join("")}</ul>`);

    case "pricing_tiers":
      return band("alt", head(s.heading) + `<div class="tiers">${s.tiers.map((t) => (
        `<div class="tier"><h3>${esc(t.name)}</h3>` +
        (t.price ? `<div class="amt">${esc(t.price)}</div>` : "") +
        (t.cadence ? `<div class="cad">${esc(t.cadence)}</div>` : "") +
        (t.features.length ? `<ul>${t.features.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : "") +
        `</div>`
      )).join("")}</div>`);

    case "stats":
      return band("statband", (s.heading ? `<h2 class="sech">${esc(s.heading)}</h2>` : "") +
        `<div class="stats">${s.stats.map((st) => (
          `<div class="stat"><b>${esc(st.value)}</b><span>${esc(st.label)}</span></div>`
        )).join("")}</div>`);

    case "testimonial":
      return band("alt", head(s.heading) + s.quotes.map((q) => (
        `<blockquote class="quote"><p>${stars(q.rating)}${esc(q.quote)}</p>${q.attribution ? `<cite>${esc(q.attribution)}</cite>` : ""}</blockquote>`
      )).join(""));

    case "schedule":
      return band("", head(s.heading) + s.events.map((e) => (
        `<div class="evt"><div class="when">${esc(e.when)}</div><div><b>${esc(e.name)}</b>` +
        `${e.description ? `<p>${esc(e.description)}</p>` : ""}</div></div>`
      )).join(""));

    case "faq":
      return band("alt", head(s.heading) + s.items.map((i) => (
        `<details class="faq"><summary>${esc(i.q)}</summary><p>${esc(i.a)}</p></details>`
      )).join(""));

    case "gallery": {
      if (!ctx.photos.length) return "";
      // Alt text names the page and the photo's place in it, not just the business, every
      // image on every page used to carry the identical alt (the business name), which is
      // the one thing image search can't use. Still nothing invented: name, section, index.
      return band("gallery-sec", head(s.heading) + `<div class="gallery">${ctx.photos.map((p, i) => (
        `<img src="${esc(p)}" alt="${esc(`${ctx.bizName}: ${s.heading || "gallery" /* rule4-ok: image alt text label, not a record */}, photo ${i + 1}`)}" loading="lazy">`
      )).join("")}</div>`);
    }

    case "map_hours": {
      if (!ctx.address && !ctx.hours.length) return "";
      const addr = ctx.address
        ? `<p class="nap">📍 ${esc(ctx.address)}${ctx.mapHref ? ` · <a href="${esc(ctx.mapHref)}" target="_blank" rel="noreferrer">Get directions</a>` : ""}` +
          `${ctx.phone ? ` · 📞 ${esc(ctx.phone)}` : ""}</p>`
        : "";
      const hrs = ctx.hours.length ? `<ul class="hoursl">${ctx.hours.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : "";
      // rule4-ok: default section heading label on the page, not a record value
      return band("alt", head(s.heading || "Visit us") + (s.note ? `<p class="secsub">${esc(s.note)}</p>` : "") + addr + hrs);
    }

    case "cta_banner":
      return band("ctaband", `<h2>${esc(s.heading)}</h2>${s.body ? `<p>${esc(s.body)}</p>` : ""}` +
        // rule4-ok: in-page anchor link target built by code, not a record
        `<a class="cta" href="${esc(ctx.ctaHref || "#register")}"${ctx.ctaAttrs ?? ""}>${esc(s.ctaText || ctx.formLabel)}</a>`);
  }
}

// ─── The facts strip ─────────────────────────────────────────────────────────
//
// The page's hard facts, rendered STRAIGHT FROM THE RECORD, no LLM prose anywhere in
// this function. That is the whole point: the owner changes a date in the editor and this
// strip changes, with no opportunity for anything to be re-invented on the way out.
//
// The absence rule is absolute. A field the owner didn't fill in produces NO row, NO label
// and NO placeholder, not "Price: TBC", not "Call for pricing". A page that says nothing
// about price is making no claim; a page that says "call for pricing" is making one. When
// the whole record is empty the strip does not render at all, which is exactly how every
// pre-existing page (details = NULL) keeps rendering byte-for-byte as it did before.

const fact = (label: string, value: string) => `<li><span>${esc(label)}</span><b>${esc(value)}</b></li>`;

/**
 * The page's facts as ONE compact hero line: "$25 · Sat 25 Jul · 9am – 5pm · 12 places".
 *
 * Replaces a separate labelled strip for two reasons the founder hit directly:
 *   - A strip holding a SINGLE fact ("PRICE / £25", alone, below the fold) reads like an
 *     orphaned table row. The strip only ever looked deliberate with several facts in it.
 *   - Scrubbing an invented subhead can leave the hero with nothing under the headline.
 *     These facts are the one thing we KNOW is true, so they belong exactly there.
 *
 * Still built from the record, never from prose, so putting it in the hero doesn't
 * reopen the hallucination hole, a fact only appears here if the owner stated it.
 */
export function renderHeroFacts(d: MicrositeDetails, currency = CURRENCY): string {
  if (Object.values(d).every((v) => v == null)) return "";
  const bits: string[] = [];

  // Free by the page's typed flag (its "priceFree" column), never by the price's words.
  if (d.free) bits.push("Free");
  else if (d.price) {
    const shown = formatPrice(d.price, currency)!;
    bits.push(d.priceUnit ? `${shown} ${d.priceUnit}` : shown);
  }
  const when = formatDateRange(d.startDate, d.endDate);
  if (when) bits.push(when);
  const time = formatTimeRange(d.startTime, d.endTime);
  if (time) bits.push(time);
  if (d.location) bits.push(d.location);
  // "12 places" carries its own meaning; a bare "12" in a dot-list would not.
  if (d.capacity) bits.push(`${d.capacity} place${d.capacity === 1 ? "" : "s"}`);

  if (!bits.length) return "";
  return `<p class="herofacts">${bits.map((b) => `<span>${esc(b)}</span>`).join("")}</p>`;
}

/**
 * The owner's own free-text notes and terms, below the fold.
 *
 * Kept out of the hero line deliberately: these are sentences, not data points, and a
 * paragraph of small print wedged between the headline and the buttons would bury the
 * call to action. The measurable facts go up top via `renderHeroFacts`.
 */
export function renderFactsNotes(d: MicrositeDetails): string {
  // The page's own key figures (micrositeDetails.ts keyFacts), as a list, first: a page made before has none.
  const key = d.keyFacts?.length ? `<ul class="facts">${d.keyFacts.map((f) => fact(f.label, f.value)).join("")}</ul>` : "";
  const notes = d.notes ? `<p class="factnote">${esc(d.notes)}</p>` : "";
  const terms = d.terms ? `<p class="factterms">${esc(d.terms)}</p>` : "";
  if (!key && !notes && !terms) return "";
  return `<section class="factstrip"><div class="wrap">${key}${notes}${terms}</div></section>`;
}

/**
 * Where the page's buttons point, and what they say.
 *
 * `ctaHref` is already restricted to http(s) by the page's store (its contract's rule), so it can't become a
 * `javascript:` link here. A `call` CTA uses the business's own verified phone number
 * rather than anything the record carries, and any CTA we can't honour falls back to the
 * built-in lead form, never to a dead button.
 */
export function resolveCta(
  d: MicrositeDetails, opts: { phone: string; defaultLabel: string },
): { href: string; attrs: string; label: string } {
  const label = d.ctaLabel || opts.defaultLabel;
  if (d.ctaType === "link" && d.ctaHref) {
    return { href: d.ctaHref, attrs: ` target="_blank" rel="noopener noreferrer"`, label };
  }
  if (d.ctaType === "call" && opts.phone) {
    // parse-only: URL / tel link format
    return { href: `tel:${opts.phone.replace(/[^0-9+]/g, "")}`, attrs: "", label };
  }
  return { href: "#register", attrs: "", label };
}

/**
 * Event structured data, emitted only when the owner has stated a start date.
 *
 * This is a real SEO win (rich results for date/place/price) and it is only safe to claim
 * BECAUSE the data now comes from the details record rather than from generated prose -
 * marking up a hallucinated date as machine-readable schema would broadcast the lie to
 * Google rather than merely print it.
 */
export function buildEventSchema(
  d: MicrositeDetails,
  page: { name: string; url: string; description?: string | null; image?: string; bizName: string; address: string },
): Record<string, unknown> | null {
  if (!d.startDate) return null;

  const schema: Record<string, unknown> = {
    "@context": "https://schema.org", "@type": "Event",
    name: page.name, startDate: d.startDate, url: page.url,
    ...(d.endDate ? { endDate: d.endDate } : {}),
    ...(page.description ? { description: page.description } : {}),
    ...(page.image ? { image: page.image } : {}),
    ...(d.capacity ? { maximumAttendeeCapacity: d.capacity } : {}),
  };

  // The event's own place only; none on file gives no place (Rule 4, the desk's ruling 10-30: never the business's address or name).
  if (d.location) schema.location = { "@type": "Place", name: d.location };
  if (page.bizName) schema.organizer = { "@type": "Organization", name: page.bizName };

  // Only emit an Offer we can express in schema.org's terms. `price` is deliberately free
  // text ("from £80"), and a half-parsed "from £80" would be published as a flat 80.
  const offer = parsePrice(d.price);
  if (offer) schema.offers = { "@type": "Offer", url: page.url, ...offer };
  return schema;
}

// Symbol → ISO code for structured data. We only RENDER dollars (see CURRENCY in
// micrositeDetails), but an owner may have typed another symbol into the free-text
// price, and publishing the wrong ISO code to Google is worse than publishing none.
const ISO_FOR_SYMBOL: Record<string, string> = { $: "USD", "£": "GBP", "€": "EUR", "¥": "JPY" };

/** `"$100"` → `{ price: "100", priceCurrency: "USD" }`. Anything hedged returns null. */
function parsePrice(raw?: string | null): { price: string; priceCurrency: string } | null {
  if (!raw) return null;
  const s = raw.trim();
  // Only a bare symbol and figure is a price; "from £80", "£80+", "£80-£120" do not fit the shape (no word is read).
  // parse-only: money format: a currency symbol and a figure
  const m = s.match(/^([$£€¥])\s?(\d[\d,]*(?:\.\d{1,2})?)$/);
  if (!m) return null;
  // parse-only: money format: thousands commas
  return { price: m[2].replace(/,/g, ""), priceCurrency: ISO_FOR_SYMBOL[m[1]] };
}

/**
 * Render the section list. Consecutive `rich_text` sections are batched into a single
 * `<section class="alt">` of cards, byte-identical to the pre-typed-sections renderer,
 * so a legacy page (or a paidStrategy magnet) looks exactly as it did before.
 */
export function renderSections(sections: MicrositeSection[], ctx: SectionRenderCtx): string {
  const out: string[] = [];
  let cards: string[] = [];
  const flush = () => {
    if (!cards.length) return;
    out.push(`<section class="alt"><div class="wrap">${cards.join("")}</div></section>`);
    cards = [];
  };
  for (const s of sections) {
    // Every type, including rich_text, goes through the SAME emptiness guard. rich_text
    // used to be pushed unconditionally here, the one type that can legitimately be
    // empty was the one type never checked.
    const html = renderSection(s, ctx);
    if (!html) continue;
    if (s.type === "rich_text") { cards.push(html); continue; }
    flush();
    out.push(html);
  }
  flush();
  return out.join("\n  ");
}

/**
 * The page body, with a floor under it.
 *
 * `renderSections` is honest about nothing: if grounding stripped every section it
 * returns "". That is CORRECT for the section list but leaves the page as hero → form.
 * When we have the business's real address/hours we render those instead, genuinely
 * useful, and true by construction since it comes from the DB, not the model.
 *
 * When we hold no location either, we render NOTHING and accept the short page. The
 * alternative is a filler band of invented copy, which is precisely what rule 2 of
 * micrositeSections.ts exists to prevent, and hero + headline + lead form is a
 * coherent, intentional-looking landing page, not a broken one. A page is never truly
 * bodiless: the hero and the `#register` form always render outside this function.
 */
export function renderPageBody(sections: MicrositeSection[], ctx: SectionRenderCtx): string {
  const html = renderSections(sections, ctx);
  if (html) return html;
  // Gated on HOURS, not address: the page already prints the address under the form, so
  // an address-only band would just repeat it two blocks later. Real opening hours are
  // content the page has nowhere else.
  if (!ctx.hours.length) return "";
  return renderSections([{ type: "map_hours" }], ctx);
}

/** The draft behind this slug, when the signed-in owner of its business is the one asking. */
async function draftForOwner(req: Request): Promise<any | null> {
  // A failed read is thrown (the route answers "something went wrong"), never "this page isn't available" (G8).
  const draft = await getMicrositeBySlug(String(req.params.slug ?? ""));
  if (!draft || draft.status === "published") return null;
  // One check for every draft route (draftAccess.ts): a signed-in login of its business.
  const { signedInBusinessOf } = await import("./draftAccess");
  return (await signedInBusinessOf(req)) === draft.businessId ? draft : null;
}

export function withDraftBanner(html: string): string {
  const banner =
    "<div style='position:sticky;top:0;z-index:1000;background:#fff7e0;border-bottom:1px solid #e8c766;" +
    "color:#5c4500;font:14px/1.45 system-ui,-apple-system,sans-serif;padding:10px 16px'>" +
    "<strong>Draft, not live.</strong> Only you can open this; the link shows nothing to anyone else. " +
    "Say \"publish it\" in your chat and it goes live at this same link.</div>";
  // parse-only: HTML/XML markup
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + banner) : banner + html;
}

export function registerMicrositeRoutes(app: Express) {
  // Lead capture from the microsite form.
  app.post("/s/:slug/register", async (req: Request, res: Response) => {
    try {
      const site = await getPublishedMicrositeBySlug(req.params.slug);
      if (!site) { res.redirect(`/s/${encodeURIComponent(req.params.slug)}`); return; }
      const b = req.body || {};
      const name = String(b.name ?? "").slice(0, 200).trim();
      const email = String(b.email ?? "").slice(0, 300).trim();
      const phone = String(b.phone ?? "").slice(0, 40).trim();
      if (name || email || phone) {
        await insertLead({
          businessId: site.businessId, source: "landing_page", micrositeId: site.id,
          name: name || null, email: email || null, phone: phone || null,
          message: `Registered via microsite: ${site.title}`,
        } as any);
        // Speed-to-lead (catalog row 93): the same person becomes a contact NOW, so Vic's
        // next tick drafts the reply. Before this, a form lead lived only in `leads` and
        // Vic, which reads `customers`, never saw them. Best effort; the receipt below
        // lands either way.
        await mirrorLeadToCrm(site.businessId, { name, email, phone }, site.title).catch((e) => backgroundWriteFailed("making the form lead a contact", e));
        // Notify the owner (feed + bell) so a captured lead never goes unseen.
        await insertFeedItem({
          businessId: site.businessId, feedType: "lead_captured", agentType: "web_assistant",
          content: `📥 New response on "${site.title}"${name ? ` from ${name}` : ""}${email ? ` (${email})` : ""}.`,
          metadata: { link: "/microsites", cta: "View responses" },
        } as any).catch((e) => backgroundWriteFailed("the note to his feed", e));
      }
      res.redirect(`/s/${encodeURIComponent(site.slug)}?registered=1#register`);
    } catch (e: any) {
      console.error("[microsite register]", e?.message);
      res.redirect(`/s/${encodeURIComponent(req.params.slug)}`);
    }
  });

  app.get("/s/:slug", async (req: Request, res: Response) => {
    try {
      // A page Claude drafted (drafts.ts, 0102) answers its own address, from its stored record and its bound figures only.
      const { serveDraftPage } = await import("./draftPage");
      if (await serveDraftPage(req, res)) return;
      const site = await getPublishedMicrositeBySlug(req.params.slug);
      // A DRAFT opens for its owner only, signed in, with a line saying it is not live
      // (Bug 106): the chat's landing page is drafted first. Anyone else gets the 404 below.
      if (!site) {
        const draft = await draftForOwner(req);
        if (draft) {
          const biz = await getBusinessById(draft.businessId);
          const figures = (await pageFigures(draft.businessId, [draft.id])).get(draft.id)!;
          const html = renderMicrositePage(draft, biz, { canonical: `${req.protocol}://${req.get("host")}/s/${esc(draft.slug)}`, figures });
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader("X-Robots-Tag", "noindex, nofollow");
          res.status(200).type("html").send(withDraftBanner(html));
          return;
        }
      }
      if (!site) {
        res.status(404).type("html").send("<!doctype html><meta charset='utf-8'><title>Not found</title><body style='font-family:system-ui;padding:3rem'>This page isn't available.</body>");
        return;
      }
      // A PUBLISHED POST LIVES ON HIS BLOG (the owner, 10-25: readable addresses): /<site>/blog/<post>; this address sends visitors there.
      if (site.templateType === "post") {
        res.redirect(301, await (await import("./blogPages")).postUrlOf(`${req.protocol}://${req.get("host")}`, site.businessId, site.slug));
        return;
      }
      await sendPublishedPage(req, res, site, `${req.protocol}://${req.get("host")}/s/${esc(site.slug)}`);
    } catch (e: any) {
      console.error("[micrositePublic]", e?.message);
      res.status(500).type("html").send("<!doctype html><title>Error</title><body>Something went wrong.</body>");
    }
  });
}

/** One published page, sent whole at its canonical address: its view counted, its rating, its bound figures, a post's extras. */
export async function sendPublishedPage(req: Request, res: Response, site: NonNullable<Awaited<ReturnType<typeof getPublishedMicrositeBySlug>>>, canonical: string): Promise<void> {
  const biz = await getBusinessById(site.businessId);
  countPageView(site).catch((e) => backgroundWriteFailed("counting the page view", e));
  // The real review rating, for the AggregateRating an engine cites, none when there are none.
  // Optional on a public page: unread, the page goes out without the rating markup, and the log names it.
  const rating = aggregateRatingFor((await getReviewsByBusinessId(site.businessId).catch((e) => optionalRead("the reviews for a public page's rating", e))) ?? []);
  const figures = (await pageFigures(site.businessId, [site.id])).get(site.id)!;
  // A published post carries its BlogPosting and its links to the blog, his home page and his trade's pages (blogPages.ts, item 3).
  res.status(200).type("html").send(await (await import("./blogPages")).withPostExtras(renderMicrositePage(site, biz, {
    canonical,
    figures,
    registered: req.query.registered === "1",
    rating,
  }), `${req.protocol}://${req.get("host")}`, site as never));
}

/**
 * The whole public page, as a pure function of the stored row + the business.
 *
 * Extracted from the route handler so the rendered HTML, hero, meta tags, JSON-LD and
 * all, is directly testable.
 */
export function renderMicrositePage(
  site: any,
  biz: any,
  opts: { canonical: string; registered?: boolean; rating?: { ratingValue: number; reviewCount: number } | null; /** Its key figures and tables, from their rows (pages.ts pageFigures). */ figures: PageFigures },
): string {
      const canonical = opts.canonical;
      const registered = !!opts.registered;
      // The page as its types: its sections, its look and colour, the facts it states (pages.ts pageView).
      const view = pageView(site);
      const storedSections = view.sections;

      const bizName = biz?.name ?? "";
      const bizAddr = biz?.address ?? "";
      const bizPhone = biz?.phone ?? "";
      // Brand Kit → the page's hero MEDIA (video or photo), a photo gallery, colors,
      // and logo. Media-first: an uploaded brand video becomes the full-bleed hero
      // background; otherwise a prominent brand photo; extra photos become a gallery.
      // parse-only: hex colour format
      const isHex = (s: unknown) => /^#[0-9a-fA-F]{6}$/.test(String(s ?? ""));
      // parse-only: file name / extension / MIME
      const isVideo = (u: string) => /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i.test(u);
      const brandMedia: string[] = Array.isArray((biz as any)?.brandPhotoUrls) ? (biz as any).brandPhotoUrls.filter(Boolean) : [];
      const heroVideo = brandMedia.find(isVideo) ?? "";
      const heroPhoto = brandMedia.find((m) => !isVideo(m)) || biz?.googlePhotoUrl || "";
      const galleryPhotos = brandMedia.filter((m) => !isVideo(m) && m !== heroPhoto);
      const photo = heroPhoto; // used for og:image + schema
      // parse-only: URL / tel link format
      const logo = biz?.logoUrl && /^https?:\/\//.test(biz.logoUrl) ? biz.logoUrl : "";
      // Per-page palette if the owner chose one, else the business's brand colours, else
      // the product defaults, so a page always renders with valid accents.
      const { primary, secondary } = resolveAccents((site as any).paletteKey, biz as any);
      const isEvent = site.templateType === "event";
      const formLabel = isEvent ? "Reserve your spot" : "Get in touch";
      // The page's HARD FACTS, each its own column; one not on file renders nothing.
      const details = { ...view.details, keyFacts: opts.figures.keyFacts, tables: opts.figures.tables };
      const mapHref = bizAddr ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(bizAddr)}` : "";
      // Real opening hours (his businessHours rows, as Google's weekday lines), only ever from the DB.
      const hours: string[] = ((biz?.openingHours ?? []) as string[]).filter((h) => h.trim());

      // The page renders its stored copy as Claude wrote it (and the owner edited it).
      const copy = {
        targetKeyword: site.targetKeyword ?? "",
        metaDescription: site.metaDescription ?? "",
        heroHeadline: site.heroHeadline || site.title,
        heroSubhead: site.heroSubhead ?? "",
        ctaText: site.ctaText || formLabel,
        sections: storedSections,
      };
      const sections = copy.sections;

      // A `gallery` section places the photos in the page flow; without one they fall
      // to the bottom as before, so legacy pages keep their trailing gallery.
      const hasGallerySection = sections.some((s) => s.type === "gallery") && galleryPhotos.length > 0;
      const cta = resolveCta(details, { phone: bizPhone, defaultLabel: copy.ctaText || formLabel });
      const sectionsHtml = renderPageBody(sections, {
        bizName, address: bizAddr, phone: bizPhone, hours, mapHref, photos: galleryPhotos, formLabel,
        ctaHref: cta.href, ctaAttrs: cta.attrs,
      });
      // Facts live in the HERO now, as one line under the headline, not in a separate
      // labelled strip. A strip with one fact in it read like an orphaned table row, and
      // the hero needs a support line when there is no subhead.
      // US-only for now (see CURRENCY): a bare "100" renders "$100", never a naked number.
      const heroFactsHtml = renderHeroFacts(details, CURRENCY);
      // Notes/terms are prose the owner wrote, not headline material, they stay below.
      const factsHtml = renderFactsNotes(details);

      // The industry's own type and the real review rating (schemaMarkup.ts), what an engine
      // reads before it decides to cite a page. Neither invented: no reviews, no rating.
      const schema: Record<string, unknown> = {
        "@context": "https://schema.org", "@type": schemaTypeFor(biz?.industry), name: bizName,
        ...(bizAddr ? { address: bizAddr } : {}), ...(bizPhone ? { telephone: bizPhone } : {}),
        url: canonical, ...(copy.metaDescription ? { description: copy.metaDescription } : {}),
        ...(photo ? { image: photo } : {}), ...(hours.length ? { openingHours: hours } : {}),
        ...(opts.rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: opts.rating.ratingValue, reviewCount: opts.rating.reviewCount, bestRating: 5 } } : {}),
      };

      // ⚠️ Individual Review nodes, but ONLY from quotes this page actually SHOWS.
      // The review wall (catalog row 87) carried an AggregateRating and nothing else, so the
      // one thing an engine would want to quote, a named customer's own words, was invisible
      // to it. Marking up reviews a page does not display is schema spam and against Google's
      // structured-data rules, so these are read back out of the rendered testimonial
      // sections: what is in the markup is exactly what a visitor reads.
      const shownQuotes = sections
        .filter((sec): sec is Extract<MicrositeSection, { type: "testimonial" }> => sec.type === "testimonial")
        .flatMap((sec) => sec.quotes ?? [])
        .filter((q) => (q.quote ?? "").trim().length > 0);
      if (shownQuotes.length) {
        schema.review = shownQuotes.map((q) => ({
          "@type": "Review",
          reviewBody: q.quote.trim(),
          // No attribution on file means no author, never "Anonymous", never invented.
          ...(q.attribution?.trim() ? { author: { "@type": "Person", name: q.attribution.trim() } } : {}),
          ...(typeof q.rating === "number" && q.rating >= 1 && q.rating <= 5
            ? { reviewRating: { "@type": "Rating", ratingValue: q.rating, bestRating: 5 } }
            : {}),
        }));
      }
      // FAQ sections are grounded in the business's own knowledge, so they're safe to
      // expose as FAQPage markup, a direct win for AI-search answer extraction.
      const faq = sections.find((s): s is Extract<MicrositeSection, { type: "faq" }> => s.type === "faq");
      const faqSchema = faq && {
        "@context": "https://schema.org", "@type": "FAQPage",
        mainEntity: faq.items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })),
      };
      // Event markup only when the OWNER stated a start date, never from generated copy.
      const eventSchema = buildEventSchema(details, {
        name: site.title, url: canonical, description: copy.metaDescription,
        image: photo || undefined, bizName, address: bizAddr,
      });

      // THE NEW DESIGN (server/pageDesign.ts; the owner's word, 10-11 night): a page made with it renders through it.
      // The same facts, sections, buttons, form and search markup as below; only the look differs. A page made before
      // it renders exactly as before.
      const designed = view.look;
      if (designed) {
        const heroFacts: PageFact[] = [];
        if (details.free) heroFacts.push({ label: "Price", value: "Free" });
        else if (details.price) heroFacts.push({ label: "Price", value: `${formatPrice(details.price, CURRENCY)}${details.priceUnit ? ` ${details.priceUnit}` : ""}` });
        const when = formatDateRange(details.startDate, details.endDate);
        if (when) heroFacts.push({ label: "When", value: when });
        const time = formatTimeRange(details.startTime, details.endTime);
        if (time) heroFacts.push({ label: "Time", value: time });
        if (details.location) heroFacts.push({ label: "Where", value: details.location });
        if (details.capacity) heroFacts.push({ label: "Places", value: String(details.capacity) });
        // The page's own photos (a gallery section carrying them) lead; else the business's own brand photos.
        const pagePhotos = sections.flatMap((s) => (s.type === "gallery" ? ((s as { photos?: PagePhoto[] }).photos ?? []) : []));
        // A page with its own key figures is about one thing (a listing): only its own photos, never the business's
        // brand photo or gallery, and no business hours (the realtor's page, 10-11: an unrelated hero, office hours).
        const aboutOne = !!details.keyFacts?.length;
        const brandPhotosHere = aboutOne ? [] : galleryPhotos;
        const heroOf: PagePhoto | null = pagePhotos[0] ?? (!aboutOne && heroPhoto ? { url: heroPhoto } : null);
        // The map on a page about one thing is that thing's place (its own location), never the business's office; without one, no map.
        const mapAt = aboutOne ? (details.location ?? "") : bizAddr;
        const mapAtHref = mapAt ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapAt)}` : "";
        const keyFacts: PageFact[] = (details.keyFacts ?? []).map((f) => ({ label: f.label, value: f.value }));
        // A key figure and the page's older single price can both be "Price": the key figure is said once, alone.
        const named = new Set(keyFacts.map((f) => f.label.trim().toLowerCase()));
        const otherFacts = heroFacts.filter((f) => !named.has(f.label.toLowerCase()));
        // Questions on every page: the model's own first, then from the facts on file (pageDesign.ts faqFromFacts).
        const asked = sections.flatMap((s) => (s.type === "faq" ? s.items : []));
        const questions = faqFromFacts({ asked, facts: keyFacts, place: aboutOne ? mapAt : null, name: bizName || null, phone: bizPhone || null, email: (biz as { email?: string | null } | null)?.email ?? null });
        const blocks: PageBlock[] = [
          { kind: "hero", eyebrow: bizName || undefined, title: copy.heroHeadline, subtitle: copy.heroSubhead || undefined, photo: heroOf, facts: [...keyFacts.slice(0, 3), ...otherFacts].slice(0, 4), cta: { label: cta.label, href: cta.href } },
          ...(keyFacts.length ? [{ kind: "facts" as const, heading: "Key numbers", items: keyFacts }] : []),
          // The page's own tables of facts on file (micrositeDetails.ts tables), under its key figures.
          ...(details.tables ?? []).map((t) => ({ kind: "table" as const, heading: t.heading, columns: t.columns, rows: t.rows })),
          ...(details.notes || details.terms ? [{ kind: "text" as const, heading: "Good to know", body: [details.notes, details.terms].filter(Boolean).join("\n\n") }] : []),
        ];
        for (const sec of sections) {
          if (sec.type === "rich_text") blocks.push({ kind: "text", heading: sec.heading, body: sec.body });
          else if (sec.type === "feature_grid") blocks.push({ kind: "features", heading: sec.heading, items: sec.items });
          else if (sec.type === "services_list") blocks.push({ kind: "features", heading: sec.heading, items: sec.items.map((i) => ({ title: i.price ? `${i.name} · ${i.price}` : i.name, description: i.description })) });
          else if (sec.type === "pricing_tiers") blocks.push({ kind: "cards", heading: sec.heading, cards: sec.tiers.map((t) => ({ title: t.name, subtitle: [t.price, t.cadence].filter(Boolean).join(" ") || undefined, note: t.features.join(" · ") || undefined })) });
          // A page with its own key figures says them once: a written figures section beside them is not drawn.
          else if (sec.type === "stats") { if (!aboutOne) blocks.push({ kind: "facts", heading: sec.heading, items: sec.stats.map((x) => ({ label: x.label, value: x.value })) }); }
          else if (sec.type === "testimonial") blocks.push({ kind: "cards", heading: sec.heading ?? "What people say" /* rule4-ok: default section heading label */, cards: sec.quotes.map((q) => ({ title: q.attribution || "A customer", note: `“${q.quote}”` })) });
          else if (sec.type === "schedule") blocks.push({ kind: "cards", heading: sec.heading, cards: sec.events.map((e) => ({ title: e.name, subtitle: e.when, note: e.description })) });
          else if (sec.type === "faq") blocks.push({ kind: "faq", heading: sec.heading, items: questions });
          else if (sec.type === "gallery") {
            const photos = ((sec as { photos?: PagePhoto[] }).photos ?? []).slice(heroOf === pagePhotos[0] ? 1 : 0);
            blocks.push({ kind: "gallery", heading: sec.heading ?? "Photos" /* rule4-ok: default section heading label */, photos: photos.length ? photos : brandPhotosHere.map((url) => ({ url })) });
          } else if (sec.type === "map_hours") {
            if (hours.length && !aboutOne) blocks.push({ kind: "facts", heading: sec.heading ?? "Hours" /* rule4-ok: default section heading label */, items: hours.map((h) => { const at = h.indexOf(":"); return at > 0 ? { label: h.slice(0, at), value: h.slice(at + 1).trim() } : { label: "Hours", value: h }; }) });
            if (mapAt) blocks.push({ kind: "map", heading: hours.length && !aboutOne ? undefined : sec.heading, address: mapAt, href: mapAtHref || undefined });
          } else if (sec.type === "cta_banner") blocks.push({ kind: "contact", heading: sec.heading, body: sec.body });
        }
        if (!sections.some((s) => s.type === "gallery") && brandPhotosHere.length) blocks.push({ kind: "gallery", heading: "Photos", photos: brandPhotosHere.map((url) => ({ url })) });
        // Then where it is, the questions, and the form: photos, location, questions, contact (the desk's order, 10-12).
        if (!sections.some((s) => s.type === "map_hours") && mapAt) blocks.push({ kind: "map", address: mapAt, href: mapAtHref || undefined });
        if (!sections.some((s) => s.type === "faq") && questions.length) blocks.push({ kind: "faq", heading: "Questions", items: questions });
        blocks.push({
          kind: "form", id: "register", heading: formLabel, action: `/s/${site.slug}/register`,
          body: isEvent ? "Save your spot, drop your details and we'll confirm." : "Leave your info and we'll get right back to you.",
          fields: [{ name: "name", label: "Your name", required: true }, { name: "email", label: "Email", type: "email" }, { name: "phone", label: "Phone", type: "tel" }],
          button: isEvent ? "Reserve my spot" : "Send",
          ...(registered ? { done: `You're on the list. ${bizName} will be in touch.` } : {}),
        });
        const head = [
          copy.targetKeyword ? `<meta name="keywords" content="${esc(copy.targetKeyword)}">` : "",
          `<script type="application/ld+json">${jsonLd(schema)}</script>`,
          questions.length ? `<script type="application/ld+json">${jsonLd({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: questions.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })) })}</script>` : "",
          eventSchema ? `<script type="application/ld+json">${jsonLd(eventSchema)}</script>` : "",
        ].join("");
        return renderDesignedPage({
          template: designed, title: `${site.title}${bizName ? ` · ${bizName}` : ""}`, description: copy.metaDescription || undefined,
          canonical, ogImage: heroOf?.url ?? null, head, blocks,
          // His colour only: a palette he chose for this page, else his brand colour; with neither, the template's own.
          // The page's own colour leads (from his words or his brochure); then a palette chosen for it; then his brand colour.
          brand: { name: bizName, logoUrl: logo || null, primary: view.accent ?? (normalizePaletteKey((site as any).paletteKey) !== BRAND_PALETTE_KEY ? primary : isHex(biz?.brandColorPrimary) ? String(biz.brandColorPrimary) : null), secondary: null, phone: bizPhone || null, email: (biz as { email?: string | null } | null)?.email ?? null, address: bizAddr || null },
        });
      }

      const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(site.title)}${bizName ? " · " + esc(bizName) : ""}</title>
${copy.metaDescription ? `<meta name="description" content="${esc(copy.metaDescription)}" />` : ""}
${copy.targetKeyword ? `<meta name="keywords" content="${esc(copy.targetKeyword)}" />` : ""}
<link rel="canonical" href="${esc(canonical)}" />
${copy.heroHeadline ? `<meta property="og:title" content="${esc(copy.heroHeadline)}" />` : ""}
${copy.metaDescription ? `<meta property="og:description" content="${esc(copy.metaDescription)}" />` : ""}
<meta property="og:type" content="website" /><meta property="og:url" content="${esc(canonical)}" />
${photo ? `<meta property="og:image" content="${esc(photo)}" />` : ""}
<meta name="twitter:card" content="summary_large_image" />
<script type="application/ld+json">${jsonLd(schema)}</script>
${faqSchema ? `<script type="application/ld+json">${jsonLd(faqSchema)}</script>` : ""}
${eventSchema ? `<script type="application/ld+json">${jsonLd(eventSchema)}</script>` : ""}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
<style>
  :root{
    --accent:${primary};--accent2:${secondary};--ink:#0f172a;--muted:#475569;
    /* Neutral colours first: browsers without color-mix() (pre-2023) get exactly the
       page we shipped before, rather than an unstyled one. */
    --wash:#f8fafc;--surface:#ffffff;--line:#e6e9f2;--hair:#eef2f7;--soft:#f4f6fb;
  }
  @supports (color: color-mix(in srgb, red 50%, white)) {
    :root{
      /* The palette has to reach past the hero to feel chosen. Derived from the accent
         so one preset restyles the whole page, washes, hairlines, card borders.
         An earlier pass used 1.5-4% and was invisible on white: if a colour choice
         can't be seen, it isn't a choice. These are strong enough to read at a glance
         while keeping --ink body text far above contrast minimums on every preset. */
      --wash:color-mix(in srgb, var(--accent) 12%, #f6f8fc);
      --surface:color-mix(in srgb, var(--accent) 3%, #ffffff);
      --line:color-mix(in srgb, var(--accent) 32%, #e6e9f2);
      --hair:color-mix(in srgb, var(--accent) 22%, #eef2f7);
      --soft:color-mix(in srgb, var(--accent) 14%, #ffffff);
    }
  }
  *{box-sizing:border-box} html,body{margin:0}
  body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:var(--ink);background:var(--wash);line-height:1.6}
  h1,h2,h3{font-family:'Sora','Inter',sans-serif}
  .wrap{max-width:820px;margin:0 auto;padding:0 22px}
  .hero{position:relative;color:#fff;text-align:center;padding:118px 0 104px;overflow:hidden;background:linear-gradient(135deg,var(--accent),var(--accent2) 70%)}
  .brandlogo{height:48px;width:auto;max-width:190px;object-fit:contain;margin:0 auto 22px;display:block;filter:drop-shadow(0 2px 10px rgba(0,0,0,.35))}
  .heromedia{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0}
  .hero::after{content:"";position:absolute;inset:0;z-index:1;background:linear-gradient(180deg,rgba(10,12,20,.42) 0%,rgba(10,12,20,.68) 100%)}
  .hero .wrap{position:relative;z-index:2}
  .gallery-sec{padding:34px 0}
  .gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}
  .gallery img{width:100%;height:200px;object-fit:cover;border-radius:16px;border:1px solid var(--line);box-shadow:0 2px 14px rgba(15,23,42,.06)}
  .badge{display:inline-block;font-size:12px;letter-spacing:.16em;text-transform:uppercase;font-weight:700;background:rgba(255,255,255,.16);backdrop-filter:blur(6px);padding:7px 16px;border-radius:999px;margin-bottom:22px}
  .hero h1{font-size:clamp(2.2rem,6vw,3.6rem);line-height:1.05;margin:0 0 16px;letter-spacing:-.02em}
  .hero p{font-size:clamp(1.05rem,2.4vw,1.3rem);max-width:600px;margin:0 auto 30px;color:#e9e9ff}
  .cta{display:inline-block;background:#fff;color:var(--accent);text-decoration:none;font-weight:700;padding:16px 34px;border-radius:14px;font-size:1.05rem;box-shadow:0 10px 30px rgba(0,0,0,.2);transition:transform .15s}
  .cta:hover{transform:translateY(-2px)}
  .call{display:inline-block;margin-left:10px;color:#fff;text-decoration:none;font-weight:600;padding:16px 20px;border:1px solid rgba(255,255,255,.4);border-radius:14px}
  section{padding:40px 0} section.alt{background:var(--surface);border-top:1px solid var(--hair);border-bottom:1px solid var(--hair)}
  .card{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:26px 28px;margin:16px 0;box-shadow:0 2px 14px rgba(15,23,42,.04)}
  .card h2{font-size:1.4rem;margin:0 0 8px} .card p{color:var(--muted);margin:0}
  /* ── facts strip: rendered straight from the owner's record, never from copy ── */
  .factstrip{padding:0;background:#fff;border-bottom:1px solid #eef2f7}
  .factstrip .wrap{padding-top:22px;padding-bottom:22px}
  .facts{list-style:none;display:flex;flex-wrap:wrap;gap:14px 34px;margin:0;padding:0}
  .facts li{display:flex;flex-direction:column;gap:2px;min-width:0}
  .facts span{font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#94a3b8}
  .facts b{font-family:'Sora','Inter',sans-serif;font-size:1.1rem;line-height:1.3;color:var(--ink);word-break:break-word}
  /* The hero's one line of hard facts: "$25 · Sat 25 Jul · 12 places".
     Dot separators come from CSS so the markup stays a clean list of spans and the
     leading dot never appears. Wraps to multiple lines on a phone. */
  .herofacts{display:flex;flex-wrap:wrap;justify-content:center;align-items:center;
    gap:6px 0;margin:14px 0 0;font-size:1.02rem;font-weight:600;letter-spacing:.01em;opacity:.95}
  .herofacts span+span::before{content:"·";margin:0 12px;opacity:.55;font-weight:400}
  .factnote{margin:14px 0 0;color:var(--muted);font-size:.95rem}
  .factterms{margin:10px 0 0;color:#94a3b8;font-size:.82rem}
  /* ── typed sections ── */
  /* An accent rule above each section heading, the cheapest way to make the chosen
     palette legible on a page whose sections are otherwise all neutral cards. */
  /* The heading itself carries the accent, not just the rule above it. This is the
     most-repeated element on the page, so it's what makes a palette read as chosen.
     Every preset is dark enough for white text, so as text on a white card each one
     clears contrast minimums comfortably. */
  .sech{font-size:1.5rem;margin:0 0 14px;letter-spacing:-.01em;position:relative;padding-top:14px;color:var(--accent)}
  .sech::before{content:"";position:absolute;top:0;left:0;width:38px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--accent),var(--accent2))}
  /* Card titles stay ink, accenting every heading level turns the page into a swatch. */
  .card h2,.tile h3,.tier h3{color:var(--ink)}
  .secsub{color:var(--muted);margin:-6px 0 14px}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
  .tile{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:20px 22px;box-shadow:0 2px 14px rgba(15,23,42,.04)}
  .tile h3{margin:0 0 6px;font-size:1.05rem} .tile p{margin:0;color:var(--muted);font-size:.95rem}
  .svc{list-style:none;margin:0;padding:0;background:var(--surface);border:1px solid var(--line);border-radius:18px;overflow:hidden}
  .svc li{display:flex;flex-wrap:wrap;align-items:baseline;gap:10px;padding:16px 22px;border-top:1px solid var(--hair)}
  .svc li:first-child{border-top:0} .svc b{font-size:1.02rem}
  .svc .p{margin-left:auto;font-weight:700;font-style:normal;color:var(--accent);white-space:nowrap}
  .svc span{flex-basis:100%;color:var(--muted);font-size:.95rem}
  .tiers{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}
  .tier{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:22px}
  .tier h3{margin:0 0 4px;font-size:1.1rem}
  .tier .amt{font-family:'Sora',sans-serif;font-size:1.9rem;font-weight:800;color:var(--accent);line-height:1.1}
  .tier .cad{color:var(--muted);font-size:.9rem}
  .tier ul{margin:14px 0 0;padding-left:18px;color:var(--muted);font-size:.95rem}
  .statband{background:linear-gradient(135deg,var(--accent),var(--accent2) 70%);color:#fff;border:0}
  .statband .sech{color:#fff;text-align:center}
  .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:18px;text-align:center}
  .stat b{display:block;font-family:'Sora',sans-serif;font-size:2.2rem;line-height:1.1}
  .stat span{opacity:.86;font-size:.9rem}
  .quote{background:var(--surface);border:1px solid var(--line);border-left:4px solid var(--accent);border-radius:14px;padding:20px 24px;margin:12px 0}
  .quote p{margin:0 0 8px;font-size:1.05rem} .quote cite{color:var(--muted);font-style:normal;font-size:.9rem}
  .stars{color:#f59e0b;letter-spacing:2px}
  .evt{display:flex;gap:18px;align-items:baseline;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 20px;margin:10px 0}
  .evt .when{font-weight:700;color:var(--accent);white-space:nowrap;font-size:.92rem}
  .evt p{margin:4px 0 0;color:var(--muted);font-size:.95rem}
  details.faq{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px 20px;margin:10px 0}
  details.faq summary{font-weight:600;cursor:pointer} details.faq p{color:var(--muted);margin:10px 0 0}
  details.faq summary::marker{color:var(--accent)}
  details.faq[open]{background:var(--soft)}
  .ctaband{background:linear-gradient(135deg,var(--accent),var(--accent2) 70%);color:#fff;text-align:center;border:0}
  .ctaband h2{margin:0 0 8px} .ctaband p{margin:0 0 18px;opacity:.9}
  .hoursl{list-style:none;margin:14px 0 0;padding:0;color:var(--muted);font-size:.95rem}
  .hoursl li{padding:5px 0;border-top:1px solid var(--hair)}
  /* Was a hardcoded indigo/violet wash, which stayed purple whichever palette the owner
     picked, the single most obvious place the choice failed to land. */
  .reg{background:linear-gradient(135deg,var(--soft),var(--surface));border:1px solid var(--line)}
  .reg h2{font-size:1.6rem}
  form{display:grid;gap:12px;margin-top:16px} form input{width:100%;padding:14px 16px;border:1px solid var(--line);border-radius:12px;font-size:1rem;font-family:inherit;background:#fff}
  form input:focus{outline:2px solid var(--accent);outline-offset:1px;border-color:transparent}
  form button{background:var(--accent);color:#fff;border:0;padding:15px;border-radius:12px;font-weight:700;font-size:1.05rem;cursor:pointer}
  form button:hover{background:var(--accent2)}
  .ok{background:#dcfce7;border:1px solid #86efac;color:#166534;padding:14px 16px;border-radius:12px;margin-bottom:8px;font-weight:600}
  .nap{color:var(--muted);font-size:.95rem} .nap a{color:var(--accent)}
  footer{padding:44px 0;text-align:center;color:#94a3b8;font-size:.85rem;border-top:2px solid var(--accent);background:var(--surface)}
</style></head>
<body>
<header class="hero">
  ${heroVideo ? `<video class="heromedia" autoplay muted loop playsinline${heroPhoto ? ` poster="${esc(heroPhoto)}"` : ""}><source src="${esc(heroVideo)}"></video>` : heroPhoto ? `<img class="heromedia" src="${esc(heroPhoto)}" alt="${esc(`${bizName}: ${copy.heroHeadline}`)}">` : ""}
  <div class="wrap">
  ${logo ? `<img class="brandlogo" src="${esc(logo)}" alt="${esc(`${bizName} logo`)}">` : ""}
  ${bizName ? `<span class="badge">${esc(bizName)}</span>` : ""}
  ${copy.heroHeadline ? `<h1>${esc(copy.heroHeadline)}</h1>` : ""}
  ${copy.heroSubhead ? `<p>${esc(copy.heroSubhead)}</p>` : ""}
  ${heroFactsHtml}
  <a class="cta" href="${esc(cta.href)}"${cta.attrs}>${esc(cta.label)}</a>
  ${bizPhone ? `<a class="call" href="tel:${esc(/* parse-only: phone digits for a tel: link */ bizPhone.replace(/[^0-9+]/g, ""))}">Call ${esc(bizPhone)}</a>` : ""}
</div></header>

<main>
  ${factsHtml}

  ${sectionsHtml}

  ${!hasGallerySection && galleryPhotos.length ? `<section class="gallery-sec"><div class="wrap"><div class="gallery">${galleryPhotos.map((p, i) => `<img src="${esc(p)}" alt="${esc(`${bizName}: ${site.title}, photo ${i + 1}`)}" loading="lazy">`).join("")}</div></div></section>` : ""}

  <section id="register"><div class="wrap">
    <div class="card reg">
      ${registered ? `<div class="ok">🎉 You're on the list! ${esc(bizName)} will be in touch.</div>` : ""}
      <h2>${esc(formLabel)}</h2>
      <p>${isEvent ? "Save your spot, drop your details and we'll confirm." : "Leave your info and we'll get right back to you."}</p>
      <form method="POST" action="/s/${esc(site.slug)}/register">
        <input name="name" placeholder="Your name" required />
        <input name="email" type="email" placeholder="Email" />
        <input name="phone" placeholder="Phone" />
        <button type="submit">${isEvent ? "Reserve my spot" : "Send"}</button>
      </form>
    </div>
    ${bizAddr ? `<p class="nap">📍 ${esc(bizAddr)}${mapHref ? ` · <a href="${esc(mapHref)}" target="_blank" rel="noreferrer">Get directions</a>` : ""}${bizPhone ? ` · 📞 ${esc(bizPhone)}` : ""}</p>` : ""}
  </div></section>
</main>
<footer>${esc(bizName)} · Powered by Cram</footer>
</body></html>`;

      return html;
}
