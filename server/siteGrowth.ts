/**
 * The site that grows on its own.
 *
 * The promise, in the owner's words: "everyone who signs up with us gets an AI website
 * which will continue to grow, and we do all kinds of things in it information-wise so
 * they get found in ChatGPT." The machinery for every piece of that already existed -
 * microsites, the publish gate, schema markup, the GEO score, the scheduler. This module
 * is the part that makes it AUTOMATIC and CONTINUOUS:
 *
 *   1. DRAFT AT BIRTH. When a business has its facts (a name, a trade, an area), a site
 *      DRAFT is composed for it through the existing generation path, status "draft",
 *      never published by us. One feed line and a first-run step ask for the owner's
 *      yes; the yes itself is the EXISTING publish gate (the Publish button /
 *      microsites.publish), so nothing new can put a page in public.
 *
 *   2. THE GROWTH LOOP. For a PUBLISHED site, a recurring pass (scheduler tick, same
 *      pattern as signals/learning) refreshes what AI engines actually read: the
 *      answers/FAQ section, built ONLY from real material (reviews, hours, offers;
 *      never his notes), every answer carrying the id of the row it came from -
 *      plus the freshness signals (row `updatedAt` → sitemap lastmod, crawler-file
 *      cache invalidated) and a recorded snapshot of the schema checks the page passes.
 *      The public renderer already emits FAQPage + LocalBusiness JSON-LD straight from
 *      these sections and the live business row, so a grown FAQ IS grown structured data.
 *
 *      APPROVAL BANDS: the first publish is the owner's explicit yes (band 3). After
 *      that, factual enrichment of the already-approved page is band 2: applied,
 *      REPORTED in the feed, and revertible in one step, the prior content is kept in
 *      the row's own JSON. Nothing beyond factual enrichment: no invented copy, no tone
 *      rewrites, and an answer without a source row is refused, structurally.
 *
 *   3. OWNER CONTROL. `paused` in the growth state (the site row's own typed column,
 *      growthPaused) stops every pass. The chat word lists that
 *      set it are gone (Improvement 34); no tool sets it yet.
 *
 * SAFETY: the whole engine is opt-in (SITE_GROWTH=on) and can be fenced to specific
 * businesses (SITE_GROWTH_ONLY_BIZ=38,39), a dev server sharing the production
 * database must never draft sites for accounts it has no business touching.
 */
import { backgroundWriteFailed } from "./notRead";
import { withBusinessScope } from "./tenant";
import {
  getActiveBusinesses,
  getReviewsByBusinessId,
  insertActivityLog,
  insertFeedItem,
} from "./db";
import { pageRows } from "./pages";
import { liveOffers } from "./offers";
import { type FaqSection, type MicrositeSection } from "./micrositeSections";
import { growthOf, keepGrowthState, pageView } from "./pages";
import { buildSchemaMarkup } from "./schemaMarkup";
import { invalidateCrawlerFiles } from "./crawlerFiles";
import { forClaude } from "./whichOne";
import { soft } from "./_core/soft";
import { namePossessive } from "../shared/possessive";

// ─── Flags ───────────────────────────────────────────────────────────────────

/** Opt-in, deliberately: OFF means this module is a boolean check and nothing else. */
export function siteGrowthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.SITE_GROWTH ?? "off").toLowerCase() === "on";
}

/** The fence. Empty = every active business; set = ONLY the listed ids are touched. */
export function siteGrowthAllowed(businessId: number, env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.SITE_GROWTH_ONLY_BIZ ?? "").trim();
  if (!raw) return true;
  // parse-only: business id in an env list
  return raw.split(",").map((s) => Number(s.trim())).filter(Number.isFinite).includes(businessId);
}

// ─── Constants ───────────────────────────────────────────────────────────────

/** The templateType of THE business site (vs. event/seasonal landing pages). */
export const HOME_TEMPLATE = "home";
/** One growth pass per site per ~day. Under 24h so it lands at drifting times. */
export const GROWTH_INTERVAL_MS = 20 * 60 * 60 * 1000;
/** Bounded per tick, like every other scheduler job here. */
export const SITE_GROWTH_BUSINESSES_PER_TICK = 2;
const ANSWERS_HEADING = "Questions people ask";

// ─── Growth state (the home site's own bookkeeping, typed) ───
//
// The state is the site row's bookkeeping (step 6, 10-19): whether he paused it, the last pass and its score are typed
// columns on the row (growthPaused, growthLastRunAt, growthLastScore); the answers it carries and its history are child
// rows (pageGrowthAnswers, pageGrowthEvents). All of it is written through the page's store (server/pages.ts
// keepGrowthState, never on the record of changes) and read back by pages.ts growthOf. What a growth pass changed on the
// page is a line on the record of changes (op "grow"), and "undo the last site update" is that line's undo
// (entities/horizontal/page.ts), answers and all.

export type AnswerSourceKind = "hours" | "contact" | "offer" | "review" | "note";
export type AnswerSource = { kind: AnswerSourceKind; ids?: number[] };
/** One answer on the page, with the record it is traceable to. */
export type SiteAnswer = { q: string; a: string; source: AnswerSource };

export type GrowthEvent = {
  at: string; // ISO
  kind: "drafted" | "grown" | "reverted" | "paused" | "resumed";
  summary: string;
};

export type SiteGrowthState = {
  paused: boolean;
  lastRunAt: string | null;
  /** The GEO score recorded at the last growth pass, ONLY when a real scan existed. */
  lastScore: number | null;
  /** The answers WE put on the page, each with its source row. The no-fabrication ledger. */
  answers: SiteAnswer[];
  /** Every line of its history, oldest first; it only grows (each line is a row of its own). */
  history: GrowthEvent[];
};

export const emptyGrowthState = (): SiteGrowthState => ({
  paused: false, lastRunAt: null, lastScore: null, answers: [], history: [],
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function pushHistory(state: SiteGrowthState, kind: GrowthEvent["kind"], summary: string, at = new Date()): SiteGrowthState {
  return { ...state, history: [...state.history, { at: at.toISOString(), kind, summary }] };
}

// ─── The no-fabrication invariant ────────────────────────────────────────────
//
// Every answer must be traceable: a source kind, and for row-backed kinds the actual
// row ids. This is checked STRUCTURALLY at the merge, an unsourced answer is refused
// no matter who built it, so a future candidate-builder bug cannot put untraceable
// text on a public page.

/** Kinds that must name their rows. `hours`/`contact` come off the business row itself. */
const ROW_KINDS = new Set<string>(["offer", "review", "note"]);

export function isSourced(raw: unknown): boolean {
  if (!isObj(raw)) return false;
  const q = raw.q, a = raw.a, s = raw.source;
  if (typeof q !== "string" || !q.trim() || typeof a !== "string" || !a.trim()) return false;
  if (!isObj(s) || typeof s.kind !== "string") return false;
  if (ROW_KINDS.has(s.kind)) {
    return Array.isArray(s.ids) && s.ids.length > 0 && s.ids.every((n) => typeof n === "number" && Number.isFinite(n));
  }
  return s.kind === "hours" || s.kind === "contact";
}

// ─── Building answers from real material ─────────────────────────────────────

/** Whole, never cut mid-word (the desk's order 6, 10-13): a page shows the whole of what it says, or leaves the item off. */
// parse-only: whitespace and character cleanup for display
const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();

export type AnswerMaterial = {
  offers: Array<{ id: number; title?: string | null; value?: string | null; description?: string | null }>;
  reviews: Array<{ id: number; rating: number | null; reviewText?: string | null; reviewerName?: string | null }>;
};

/**
 * The candidate answers, deterministically, from what is really on file. NO LLM: band-2
 * enrichment may only restate records, so every answer is assembled verbatim from row
 * values and stamped with the rows it came from. Thin account → few (or no) candidates -
 * an honestly thin page.
 */
export function buildAnswerCandidates(
  biz: { name?: string | null; address?: string | null; phone?: string | null; email?: string | null; openingHours?: string[] },
  material: AnswerMaterial,
): SiteAnswer[] {
  const name = clean(biz.name) || "the business";
  const out: SiteAnswer[] = [];

  // Opening hours, the single most-asked question, straight off the business row.
  const hours: string[] = (biz.openingHours ?? []).filter((h) => !!h.trim());
  if (hours.length) {
    out.push({ q: `When is ${name} open?`, a: hours.map((h) => clean(h)).join("; "), source: { kind: "hours" } });
  }

  // Where / how to reach, address is required, phone/email ride along when real.
  const address = clean(biz.address);
  if (address) {
    const phone = clean(biz.phone);
    const email = clean(biz.email);
    const a = [address, phone ? `Call ${phone}.` : "", email ? `Email ${email}.` : ""].filter(Boolean).join(" ");
    out.push({ q: `Where is ${name} located?`, a, source: { kind: "contact" } });
  }

  // Current offers, owner-authored rows, so quoting them is not invention. They expire:
  // the candidate simply stops existing, and the growth pass retires the answer.
  const offers = material.offers.filter((o) => clean(o.title));
  if (offers.length) {
    out.push({
      q: `What's on at ${name} right now?`,
      a: offers.map((o) => [clean(o.title), clean(o.value)].filter(Boolean).join(", ")
        + (o.description ? `. ${clean(o.description)}` : "")).join(" · "),
      source: { kind: "offer", ids: offers.map((o) => o.id) },
    });
  }

  // What customers say, VERBATIM happy reviews, attributed, newest first. The one
  // thing an engine most wants to quote, and the one thing we may never write ourselves.
  const quotes = material.reviews
    .filter((r) => r.rating != null && r.rating >= 4 && clean(r.reviewText))
    .sort((a, b) => b.id - a.id)
    .slice(0, 2);
  if (quotes.length) {
    out.push({
      q: `What do customers say about ${name}?`,
      a: quotes.map((r) => `“${clean(r.reviewText)}”${r.reviewerName ? `: ${clean(r.reviewerName)}` : ""}`).join(" "),
      source: { kind: "review", ids: quotes.map((r) => r.id) },
    });
  }

  // No note goes on a public page: whether a note is fit to publish was a word list (password, wifi, private...)
  // reading his sentence (rule 14, 10-16), and no typed "public" mark exists on a note.

  return out;
}

// ─── Growing the page (pure) ─────────────────────────────────────────────────

// parse-only: case and punctuation folded for exact dedupe of our own questions
const qKey = (q: string) => q.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export type GrowResult = {
  sections: MicrositeSection[];
  answers: SiteAnswer[];
  added: SiteAnswer[];
  refreshed: SiteAnswer[];
  removed: SiteAnswer[];
  /** Candidates refused for lacking a traceable source. Always 0 in healthy runs. */
  refused: number;
  changed: boolean;
};

/**
 * One growth pass over a page's sections, pure and testable.
 *
 * The ledger (`state.answers`) is REBUILT from the current candidates each run rather
 * than accumulated: real material is re-read every time, so an answer whose source
 * vanished (an offer ended) retires with it, a changed source refreshes its answer, and
 * an unchanged run is a byte-identical no-op, which is what makes the pass idempotent.
 *
 * Items in an existing FAQ that we did NOT put there (the generator wrote them and the
 * owner published them) are foreign: they are kept, ahead of ours, untouched. Band 2
 * means enrichment only, this function is structurally unable to rewrite approved copy.
 */
export function growPage(
  sections: MicrositeSection[],
  state: SiteGrowthState,
  candidates: unknown[],
): GrowResult {
  const sourced = candidates.filter(isSourced).map((c) => c as SiteAnswer);
  const refused = candidates.length - sourced.length;

  const prevByKey = new Map(state.answers.map((a) => [qKey(a.q), a]));
  const faqIdx = sections.findIndex((s): s is FaqSection => s.type === "faq");
  const faq = faqIdx >= 0 ? (sections[faqIdx] as FaqSection) : null;
  // Foreign = FAQ items that are not ours (by question). Owner-approved; never touched.
  const foreign = (faq?.items ?? []).filter((i) => !prevByKey.has(qKey(i.q)));

  // Ours: the current candidates, deduped by question; every one kept (foreign items hold their places first).
  const answers: SiteAnswer[] = [];
  const seen = new Set<string>();
  for (const c of sourced) {
    const k = qKey(c.q);
    if (seen.has(k)) continue;
    answers.push(c);
    seen.add(k);
  }

  const added = answers.filter((a) => !prevByKey.has(qKey(a.q)));
  const refreshed = answers.filter((a) => {
    const prev = prevByKey.get(qKey(a.q));
    return !!prev && prev.a !== a.a;
  });
  const removed = state.answers.filter((a) => !seen.has(qKey(a.q)));
  const changed = added.length > 0 || refreshed.length > 0 || removed.length > 0;

  if (!changed) return { sections, answers: state.answers, added, refreshed, removed, refused, changed };

  const items = [...foreign, ...answers.map((a) => ({ q: a.q, a: a.a }))];
  let next: MicrositeSection[];
  if (items.length === 0) {
    // Everything retired and nothing foreign, the section goes rather than sit empty.
    next = faq ? sections.filter((_, i) => i !== faqIdx) : sections;
  } else if (faq) {
    next = sections.map((s, i) => (i === faqIdx ? { ...faq, items } : s));
  } else {
    next = [...sections, { type: "faq", heading: ANSWERS_HEADING, items }];
  }
  return { sections: next, answers, added, refreshed, removed, refused, changed };
}

/** Growth passes only run on a live, unpaused site that hasn't run in ~a day. */
export function shouldRunGrowth(state: SiteGrowthState, now = Date.now()): boolean {
  if (state.paused) return false;
  if (!state.lastRunAt) return true;
  const t = Date.parse(state.lastRunAt);
  return Number.isNaN(t) ? true : now - t >= GROWTH_INTERVAL_MS;
}

// ─── The owner-facing lines ──────────────────────────────────────────────────

const KIND_PHRASE: Record<AnswerSourceKind, string> = {
  review: "your own reviews",
  hours: "your opening hours",
  contact: "your contact details",
  offer: "your current offers",
  note: "your own notes",
};

export function sourcePhrase(kinds: AnswerSourceKind[]): string {
  const uniq = kinds.filter((k, i) => kinds.indexOf(k) === i).map((k) => KIND_PHRASE[k]).filter(Boolean);
  if (!uniq.length) return "your own records";
  if (uniq.length === 1) return uniq[0];
  return `${uniq.slice(0, -1).join(", ")} and ${uniq[uniq.length - 1]}`;
}

/**
 * The feed line for an applied growth pass. The visibility claim is gated hard:
 * a real scan (geoScoreUpdatedAt) is the ONLY thing that may put a number here,
 * and movement is only claimed between two recorded scans. No scan = no claim.
 */
export function growthFeedLine(input: {
  added: number;
  refreshed: number;
  removed: number;
  kinds: AnswerSourceKind[];
  score: number | null;
  prevScore: number | null;
  checks: string[];
}): string {
  const bits: string[] = [];
  const n = (x: number, w: string) => `${x} ${w}${x === 1 ? "" : "s"}`;
  if (input.added > 0) bits.push(`gained ${n(input.added, "answer")} AI assistants can quote, from ${sourcePhrase(input.kinds)}`);
  else if (input.refreshed > 0) bits.push(`refreshed ${n(input.refreshed, "answer")} AI assistants can quote, from ${sourcePhrase(input.kinds)}`);
  if (input.added > 0 && input.refreshed > 0) bits[0] += ` (and refreshed ${n(input.refreshed, "answer")})`;
  if (input.removed > 0) bits.push(`retired ${n(input.removed, "answer")} that no longer applied`);
  const what = bits.length ? bits.join(", and ") : "was updated";

  let visibility = "";
  if (input.score != null) {
    if (input.prevScore != null && input.prevScore !== input.score) {
      visibility = ` AI visibility ${input.prevScore} → ${input.score}/100.`;
    } else {
      const checks = input.checks.join(", ");
      visibility = checks
        ? ` AI visibility ${input.score}/100, your page now carries: ${checks}.`
        : ` AI visibility ${input.score}/100.`;
    }
  }
  return `🌱 Your site ${what}.${visibility}`;
}

export function draftFeedLine(bizName: string): string {
  return `🌐 Your website is drafted, built from ${namePossessive(bizName)} real details, and not public yet. Look it over and say yes, and it goes live and keeps growing from there.`;
}

// ─── Birth facts ─────────────────────────────────────────────────────────────

/** Enough of first-run to draft honestly: a name, a trade, an area. Nothing else. */
export function hasBirthFacts(biz: { name?: string | null; address?: string | null; vertical?: string | null; industry?: string | null }): boolean {
  const name = (biz.name ?? "").trim();
  const area = (biz.address ?? "").trim();
  const industry = (biz.industry ?? "").trim().toLowerCase();
  const trade = (biz.vertical ?? "").trim() || (industry && industry !== "other" ? industry : "");
  return !!(name && area && trade);
}

export function findHomeSite<T extends { templateType?: string | null }>(sites: T[]): T | null {
  return sites.find((s) => s.templateType === HOME_TEMPLATE) ?? null;
}

// ─── DB-bound operations ─────────────────────────────────────────────────────

type BizRow = {
  id: number;
  name: string;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  openingHours?: string[];
  vertical?: string | null;
  industry?: string | null;
  geoScore?: number | null;
  geoScoreUpdatedAt?: Date | null;
};

/** The growth state kept on the home site, through the page's store; a refusal throws with its words. */
async function saveGrowthState(site: { id: number; businessId: number }, growth: SiteGrowthState): Promise<void> {
  const w = await keepGrowthState(site.businessId, site.id, growth);
  if (!w.ok) throw new Error(w.refused);
}

/**
 * Ensure a DRAFT exists for a business that has its birth facts. Idempotent by
 * existence: one home site per business, ever, a re-run finds it and does nothing.
 * NEVER publishes: the row is born status "draft" and stays there until the owner's
 * yes goes through the existing publish gate.
 *
 * This is also the backfill entry point (scripts/backfill-site-drafts.ts).
 */
export async function ensureSiteDraft(biz: BizRow): Promise<{ created: boolean; siteId: number | null; reason?: string }> {
  const sites = await pageRows(biz.id);
  const existing = findHomeSite(sites as Array<{ templateType?: string | null; id: number }>);
  if (existing) return { created: false, siteId: existing.id, reason: "exists" };
  if (!hasBirthFacts(biz)) return { created: false, siteId: null, reason: "facts" };

  // Lazy import: the generator pulls the LLM stack, which unit tests and the tick's
  // cheap no-op path should never pay for.
  const { draftBusinessSite } = await import("./routers/microsites");
  // The growth state is made with the page, in the same write.
  const growth = pushHistory(emptyGrowthState(), "drafted", "Drafted your site from your real details, waiting on your yes to go live.");
  const site = await draftBusinessSite(biz, growth);
  await insertFeedItem({
    businessId: biz.id,
    feedType: "briefing",
    agentType: "microsites",
    content: draftFeedLine(biz.name),
    metadata: {
      link: `/microsites?focus=${(site as { id: number }).id}&edit=1`,
      cta: "Review your site",
      kind: "site_draft",
      micrositeId: (site as { id: number }).id,
    },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", action: "site_drafted",
    details: `Auto-drafted the business site (microsite #${(site as { id: number }).id}, status draft) from first-run facts.`,
  }).catch((e) => backgroundWriteFailed("the activity log line (site_drafted)", e));
  console.log(`[SiteGrowth] drafted home site #${(site as { id: number }).id} for business #${biz.id}`);
  return { created: true, siteId: (site as { id: number }).id };
}

export type GrowthRunOutcome =
  | { kind: "drafted"; siteId: number }
  | { kind: "grown"; siteId: number; added: number; refreshed: number; removed: number }
  | { kind: "skipped"; why: "no-facts" | "awaiting-yes" | "paused" | "not-due" | "unchanged" | "draft-not-allowed" };

/**
 * One business through the loop: draft when missing, grow when published + due.
 * `allowDraft` lets the tick bound LLM spend to one fresh draft per pass.
 */
export async function runSiteGrowthForBusiness(biz: BizRow, opts: { allowDraft?: boolean; now?: number } = {}): Promise<GrowthRunOutcome> {
  const now = opts.now ?? Date.now();
  const sites = await pageRows(biz.id);
  const home = findHomeSite(sites);

  if (!home) {
    if (!hasBirthFacts(biz)) return { kind: "skipped", why: "no-facts" };
    if (opts.allowDraft === false) return { kind: "skipped", why: "draft-not-allowed" };
    const r = await ensureSiteDraft(biz);
    return r.created && r.siteId ? { kind: "drafted", siteId: r.siteId } : { kind: "skipped", why: "no-facts" };
  }

  if (home.status !== "published") return { kind: "skipped", why: "awaiting-yes" };
  const state = await growthOf(biz.id, home);
  if (state.paused) return { kind: "skipped", why: "paused" };
  if (!shouldRunGrowth(state, now)) return { kind: "skipped", why: "not-due" };

  // Real material only, each read fail-soft so one stuttering table degrades one
  // source, never the pass.
  const [offers, reviews] = await Promise.all([
    soft(liveOffers(biz.id), [], "siteGrowth:offers"),
    soft(getReviewsByBusinessId(biz.id), [], "siteGrowth:reviews"),
  ]);
  const candidates = buildAnswerCandidates(biz, {
    offers: offers as AnswerMaterial["offers"],
    reviews: reviews as AnswerMaterial["reviews"],
  });

  const sections = pageView(home).sections;
  const grow = growPage(sections, state, candidates);
  if (grow.refused > 0) {
    console.error(`[SiteGrowth] refused ${grow.refused} unsourced answer candidate(s) for business #${biz.id}, nothing untraceable goes on the page.`);
  }

  // The scan is the ONLY source of a visibility number. geoScoreUpdatedAt unset = never
  // scanned = no claim, whatever sits in the score column.
  const scanned = biz.geoScoreUpdatedAt != null;
  const score = scanned && typeof biz.geoScore === "number" ? biz.geoScore : null;
  let checks: string[] = [];
  try {
    // parse-only: our own schema check labels
    checks = buildSchemaMarkup(biz as never).included.filter((c) => !/^business name|^type \(/.test(c));
  } catch { /* a schema snapshot is reporting, never a reason to fail the pass */ }

  if (!grow.changed) {
    // Nothing new to say: stamp the pass (freshness of the LOOP, not of the page) and
    // stay silent, a feed line about nothing teaches owners to skip the real ones.
    await saveGrowthState(home, { ...state, lastRunAt: new Date(now).toISOString(), lastScore: score ?? state.lastScore });
    return { kind: "skipped", why: "unchanged" };
  }

  const kinds = [...grow.added, ...grow.refreshed].map((a) => a.source.kind);
  const summaryBits: string[] = [];
  if (grow.added.length) summaryBits.push(`added ${grow.added.length} answer(s) from ${sourcePhrase(grow.added.map((a) => a.source.kind))}`);
  if (grow.refreshed.length) summaryBits.push(`refreshed ${grow.refreshed.length}`);
  if (grow.removed.length) summaryBits.push(`retired ${grow.removed.length} whose source ended`);
  const summary = `${summaryBits.join(", ")}${checks.length ? `; page carries ${checks.join(", ")}` : ""}`;

  const nextState: SiteGrowthState = pushHistory(
    { ...state, lastRunAt: new Date(now).toISOString(), lastScore: score ?? state.lastScore, answers: grow.answers },
    "grown",
    summary,
    new Date(now),
  );

  // The sections it rewrote are one line on the record of changes (op "grow"), with the answers they replaced kept for its
  // undo: "undo the last site update" is that line's undo, back to the version the owner last had.
  const w = await keepGrowthState(biz.id, home.id, nextState, { sections: grow.sections }, { op: "grow", undoState: { answers: state.answers } });
  if (!w.ok) throw new Error(w.refused);
  invalidateCrawlerFiles(); // sitemap lastmod + llms.txt pick the change up now, not in 10 minutes

  await insertFeedItem({
    businessId: biz.id,
    feedType: "briefing",
    agentType: "microsites",
    content: growthFeedLine({
      added: grow.added.length, refreshed: grow.refreshed.length, removed: grow.removed.length,
      kinds, score, prevScore: state.lastScore, checks,
    }),
    metadata: {
      link: `/microsites?focus=${home.id}`,
      cta: "See your site",
      kind: "site_growth",
      micrositeId: home.id,
      added: grow.added.length,
      refreshed: grow.refreshed.length,
      removed: grow.removed.length,
      revertPrompt: "Undo the last site update",
      pausePrompt: "Stop growing my site",
    },
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  await insertActivityLog({
    businessId: biz.id, actorType: "ai", action: "site_grown",
    details: `Site #${home.id}: ${summary}`,
  }).catch((e) => backgroundWriteFailed("the activity log line (site_grown)", e));
  console.log(`[SiteGrowth] grew site #${home.id} for business #${biz.id}: ${summary}`);
  return { kind: "grown", siteId: home.id, added: grow.added.length, refreshed: grow.refreshed.length, removed: grow.removed.length };
}

// ─── The owner's controls, as tools Claude calls (Improvement 34) ───────────────────────
//
// Pause, resume, undo the last update and "what changed" were answers to phrase patterns
// (detectSiteGrowthAsk) on the model-off path only, so they had no path at all once that
// went. They are tools now: site_changes reads, and site_growth (typed action) is held for
// the owner's "Go ahead?" before it changes anything (band 3, shared/bands.ts).

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** What changed on the site by itself, from the recorded history. Pure. */
export function describeSiteChanges(state: SiteGrowthState, siteTitle: string): string {
  if (!state.history.length) {
    return `I haven't changed "${siteTitle}" yet${state.paused ? " (site updates are paused)" : ""}. When I do, every change lands here and in your feed, and it can be undone.`;
  }
  const lines = [...state.history].reverse().map((e) => `- ${dayLabel(e.at)}: ${e.summary}`);
  return [
    `What changed on "${siteTitle}"${state.paused ? " (updates are paused right now)" : ""}:`,
    "",
    ...lines,
    "",
    "The last update can be undone, and the updates can be paused.",
  ].join("\n");
}

/** Flip the pause flag. Returns the site's title, or null when there is no site yet. */
export async function setSiteGrowthPaused(businessId: number, paused: boolean): Promise<{ title: string; already: boolean } | null> {
  const sites = await pageRows(businessId);
  const home = findHomeSite(sites);
  if (!home) return null;
  const state = await growthOf(businessId, home);
  if (state.paused === paused) return { title: home.title, already: true };
  const next = pushHistory({ ...state, paused }, paused ? "paused" : "resumed",
    paused ? "Paused the automatic site updates at your ask." : "Resumed the automatic site updates at your ask.");
  await saveGrowthState(home, next);
  await insertActivityLog({
    businessId, actorType: "ai", action: paused ? "site_growth_paused" : "site_growth_resumed",
    details: `Site #${home.id} growth ${paused ? "paused" : "resumed"} by owner ask.`,
  }).catch((e) => backgroundWriteFailed("the activity log line (an action)", e));
  return { title: home.title, already: false };
}

/**
 * One action restores the previous version: the last automatic update's line on the record of changes, undone (its
 * sections and the answers they replaced put back, entities/horizontal/page.ts). Returns what happened, for the reply.
 */
export async function revertLastSiteGrowth(businessId: number): Promise<{ title: string; reverted: boolean; changedSince?: boolean } | null> {
  const sites = await pageRows(businessId);
  const home = findHomeSite(sites);
  if (!home) return null;
  const { lastPageChange } = await import("./pages");
  const last = await lastPageChange(businessId, home.id, "grow");
  if (!last) return { title: home.title, reverted: false };
  // His own change to the same part of the page since: putting the update back would write over it.
  if (last.changedSince) return { title: home.title, reverted: false, changedSince: true };
  const { undoEntityChange } = await import("./entities/store");
  await undoEntityChange(businessId, last);
  const reverted = (await lastPageChange(businessId, home.id, "grow"))?.id !== last.id;
  if (reverted) {
    invalidateCrawlerFiles();
    await insertActivityLog({
      businessId, actorType: "ai", action: "site_growth_reverted",
      details: `Site #${home.id}: the update of change #${last.id} put back.`,
    }).catch((e) => backgroundWriteFailed("the activity log line (site_growth_reverted)", e));
  }
  return { title: home.title, reverted };
}

const NO_SITE = "You don't have a site with me yet. Once your details are in I'll draft one, and nothing goes live without your yes.";

/** site_changes: what changed on the site by itself. Reads only. */
export async function execSiteChanges(businessId: number): Promise<string> {
  const sites = await pageRows(businessId);
  const home = findHomeSite(sites);
  if (!home) return NO_SITE;
  return describeSiteChanges(await growthOf(businessId, home), home.title);
}

/** site_growth: pause, resume, or undo the last automatic update; Claude's typed action. */
export async function execSiteGrowth(businessId: number, args: { action?: unknown }): Promise<string> {
  const action = String(args?.action ?? "");
  if (action === "pause" || action === "resume") {
    const paused = action === "pause";
    const r = await setSiteGrowthPaused(businessId, paused);
    if (!r) return NO_SITE;
    if (r.already) return paused
      ? `Site updates were already paused. "${r.title}" stays as it is until you turn them back on.`
      : `Site updates were already on for "${r.title}".`;
    return paused
      ? `Paused the automatic site updates. "${r.title}" stays exactly as it is until you turn them back on.`
      : `Turned the automatic site updates back on for "${r.title}". Every change lands in your feed and can be undone.`;
  }
  if (action === "undo_last") {
    const r = await revertLastSiteGrowth(businessId);
    if (!r) return "You don't have a site with me yet, so there's nothing to undo.";
    return r.reverted
      ? `"${r.title}" is back to the previous version. The last automatic update is off the page.`
      : r.changedSince
        ? `The last automatic update to "${r.title}" was not put back: you changed the same part of the page since, and putting it back would undo your change. Nothing was changed.`
        : `There's nothing to undo on "${r.title}": it hasn't been changed since the version you approved.`;
  }
  return `Nothing was changed: no action was passed.\n\n${forClaude("site_growth takes action pause, resume or undo_last, as he says.")}`;
}

// ─── The tick ────────────────────────────────────────────────────────────────

let cursor = 0;

/**
 * The scheduler's entry point. No-op unless SITE_GROWTH=on; honours the
 * SITE_GROWTH_ONLY_BIZ fence; bounded per tick; at most ONE fresh draft (the only
 * LLM spend in here) per pass. Errors contained per business, like every other job.
 */
export async function runSiteGrowthTick(now = Date.now()): Promise<number> {
  if (!siteGrowthEnabled()) return 0;
  let processed = 0;
  try {
    const all = (await getActiveBusinesses(14)).filter((b) => siteGrowthAllowed(b.id));
    if (!all.length) return 0;
    const batch: typeof all = [];
    for (let i = 0; i < Math.min(SITE_GROWTH_BUSINESSES_PER_TICK, all.length); i++) {
      batch.push(all[(cursor + i) % all.length]);
    }
    cursor = (cursor + batch.length) % all.length;
    let drafted = false;
    for (const biz of batch) await withBusinessScope(biz.id, async () => {
      try {
        const r = await runSiteGrowthForBusiness(biz as BizRow, { allowDraft: !drafted, now });
        if (r.kind === "drafted") drafted = true;
        if (r.kind !== "skipped") console.log(`[SiteGrowth] biz #${biz.id}: ${r.kind}`);
        processed++;
      } catch (err) {
        console.error(`[SiteGrowth] business #${biz.id} failed:`, (err as Error)?.message ?? err);
      }
    });
  } catch (err) {
    console.error("[SiteGrowth] tick failed:", (err as Error)?.message ?? err);
  }
  return processed;
}
