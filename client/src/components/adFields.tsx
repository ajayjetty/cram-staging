import { cn } from "@/lib/utils";
import {
  CREATIVE_LIMITS,
  bracketsToMetaRange,
  describeAge,
  minTotalDailyBudget,
  projectedSpend,
  splitDailyBudget,
  type AdPlatformKey,
} from "../../../server/adPlatformSpecs";
// Reused, not reimplemented: the same collapse the LAUNCH payloads use. If the UI and the
// payload builders disagreed about which platforms a plan bills on, the split shown to the
// owner would be a different number from the one that leaves their card, which is exactly
// the class of bug this file exists to close.
import { platformsOf } from "../../../server/adPlatforms/metaPayloads";
// Pure display + rounding helpers only, `server/currency.ts` uses global fetch and
// nothing Node-specific, so the browser bundle is fine.
import { currencyPrefix, formatMoney, normalizeCurrency } from "../../../server/currency";
import { namePossessive } from "../../../shared/possessive";

/**
 * The SHARED, PURE vocabulary for editing a paid-ads plan.
 *
 * Everything the Paid Ads editor needs to *say* about a campaign, who it reaches, what
 * it costs, whether the copy fits, is derived HERE from live form state, never stored.
 *
 * That's the whole point. The old editor rendered `audience.customNote`, a sentence the
 * LLM wrote once at generation time, in a Textarea labelled "Targeting note". Dragging
 * the radius slider from 5 to 25 miles changed nothing about it: the note still said
 * "within 5 miles", because no code anywhere recomputed it. The owner's own words are
 * still worth keeping, so they survive as a separate optional field, but they no longer
 * masquerade as a summary of settings they can't affect.
 *
 * Rule for this module: no React state, no side effects, no platform constants of its
 * own. Numbers and limits come from `server/adPlatformSpecs.ts` so the editor, the launch
 * payloads and the paste-ready checklist cannot drift apart.
 */

// ── platforms ───────────────────────────────────────────────────────────────────

/** Stable display order, so the split reads the same way every render. */
const PLATFORM_ORDER: AdPlatformKey[] = ["meta", "google"];
export const PLATFORM_LABEL: Record<AdPlatformKey, string> = { meta: "Meta", google: "Google" };

/** Strategy surfaces (`meta_feed`, `google_search`, …) → the two platforms that BILL. */
export function billingPlatforms(platforms: string[] | undefined | null): AdPlatformKey[] {
  const found = platformsOf({ platforms: Array.isArray(platforms) ? platforms : [] });
  // parse-only: typed platform keys
  return PLATFORM_ORDER.filter((p) => found.includes(p));
}

/** Which platform a single creative belongs to. Meta is the default surface. */
export function platformKeyOf(surface?: string): AdPlatformKey {
  // parse-only: typed platform surface key
  return (surface ?? "").startsWith("google") ? "google" : "meta";
}

/** Which billing platforms the owner has actually connected an ad account for. */
export type ConnectedPlatforms = Partial<Record<AdPlatformKey, boolean>>;

export type ConnectedCreativeSplit<T> = {
  /** Creatives whose platform is connected (so the AUTO-LAUNCH flow can run them). */
  shown: T[];
  /** The rest, kept in the plan, just not surfaced in the editor/preview. */
  hidden: T[];
  /** The platforms behind `hidden`, in display order, for a "Connect X to run these" note. */
  hiddenPlatforms: AdPlatformKey[];
  /** True when the connected filter actually removed something. */
  filtered: boolean;
};

/**
 * Split a plan's creatives into what the AUTO-LAUNCH flow can run vs. what it can't,
 * by which ad platforms are CONNECTED.
 *
 * THE BUG THIS EXISTS FOR: the editor's Ads tab and the card's "how they'll look" preview
 * rendered every creative a plan targets, including three Google search-ad mockups next
 * to the Meta ones when only Meta was connected, i.e. ads the owner can't one-click launch.
 * The founder: "show only what is connected (meta, google) inside the ads, if the google
 * connector is not connected, no need to create ads for it too."
 *
 * SCOPE: this is ONLY for the editor + preview (the auto-launch surface). The launch
 * CHECKLIST / handoff, the manual paste-into-Ads-Manager flow, works with NO connection
 * and must keep showing every targeted platform, so it never calls this.
 *
 * NOTHING CONNECTED: show every creative the plan holds (`filtered: false`). An empty editor
 * for someone who simply hasn't linked an account yet is worse than showing ads they can't
 * yet auto-launch, and the manual checklist is still their route. Once at least one
 * platform is connected, unconnected-platform creatives are held back and named in a note.
 */
export function creativesForConnected<T extends { platform?: string }>(
  creatives: T[],
  connected: ConnectedPlatforms,
): ConnectedCreativeSplit<T> {
  const anyConnected = PLATFORM_ORDER.some((p) => connected[p]);
  if (!anyConnected) {
    return { shown: creatives, hidden: [], hiddenPlatforms: [], filtered: false };
  }
  const shown: T[] = [];
  const hidden: T[] = [];
  for (const c of creatives) {
    if (connected[platformKeyOf(c.platform)]) shown.push(c);
    else hidden.push(c);
  }
  const hiddenPlatforms = PLATFORM_ORDER.filter((p) => hidden.some((c) => platformKeyOf(c.platform) === p));
  return { shown, hidden, hiddenPlatforms, filtered: hidden.length > 0 };
}

// ── age ─────────────────────────────────────────────────────────────────────────

/** What each platform actually receives, the two products model age differently. */
export function describePlatformAge(brackets: string[]): { meta: string; google: string } {
  const { min, max } = bracketsToMetaRange(brackets);
  const n = brackets.length;
  return {
    meta: `${min}–${max >= 65 ? "65+" : max}`,
    google: n ? `${n} bracket${n === 1 ? "" : "s"}` : "all brackets",
  };
}

// ── budget ──────────────────────────────────────────────────────────────────────

/**
 * An even split lands on cents ($12.5), show it the way a card statement would.
 *
 * `currency` is the plan's `budgetCurrency`; null/USD keeps the exact dollar formatting
 * this has always produced (no thousands separator, `$12.50` for a split). Anything else
 * goes through `Intl`, because a plan converted into the ad account's currency showing a
 * `$` is the original bug wearing a different hat.
 */
export const money = (n: number, currency?: string | null) => {
  const code = normalizeCurrency(currency) ?? "USD";
  if (code === "USD") return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
  return formatMoney(n, code);
};

/** "$" / "₹" / "SEK ", for figures rendered as animated digits rather than a string. */
export const moneyPrefix = (currency?: string | null) => currencyPrefix(currency);

export type BudgetContext = {
  /** The plan's own `budgetCurrency`. Null = the legacy implicit-dollars assumption. */
  currency?: string | null;
  /**
   * The connected ad account's `minimumDailyBudget`, in ITS currency. Pass it ONLY when
   * that currency matches the plan's, ₹95.81 measured against a $25 budget is nonsense.
   */
  accountMinimum?: number | null;
};

/** Round up to a half-decade: 191.62 → 200, 1,916 → 2,000. Presets should read like money. */
function niceUp(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const step = 10 ** Math.floor(Math.log10(n)) / 2;
  return Math.ceil(Number((n / step).toFixed(6))) * step;
}

/** The founder's dollar ladder. Only meaningful for a plan actually budgeted in dollars. */
const USD_BUDGET_PRESETS = [10, 20, 50, 100, 200];

/**
 * Everything the budget panel states, from one daily figure.
 *
 * The daily number is the COMBINED total across the platforms this plan runs on, it is
 * split, not duplicated. (It used to be handed to each adapter unchanged, so "$50/day" on
 * both Meta and Google spent $100/day.)
 *
 * The slider bounds and presets are derived rather than fixed because of the currency
 * conversion: once a plan is ₹2,406/day, a slider capped at 500 clamps silently, and the
 * first drag would knock the budget down by 80% while the label still read ₹2,406.
 */
export function buildBudgetSummary(
  budgetDaily: number,
  durationDays: number,
  platforms: string[] | undefined,
  ctx: BudgetContext = {},
) {
  const currency = normalizeCurrency(ctx.currency) ?? "USD";
  const plats = billingPlatforms(platforms);
  const split = splitDailyBudget(budgetDaily, plats);
  const spend = projectedSpend(budgetDaily, durationDays, plats);
  const minTotal = minTotalDailyBudget(plats, ctx.accountMinimum);

  // In dollars the ladder is the one the founder picked. In any other currency a "10/day"
  // chip is meaningless (₹10 is 10% of Meta's floor), so the rungs come from the account's
  // OWN published minimum, a real number, not a guessed exchange rate.
  const presets = currency === "USD" && ctx.accountMinimum == null
    ? USD_BUDGET_PRESETS.filter((v) => v >= minTotal)
    : Array.from(new Set([1, 2, 5, 10, 20].map((m) => niceUp(minTotal * m)))).filter((v) => v >= minTotal);

  const sliderMax = Math.max(500 * (currency === "USD" ? 1 : 0), presets[presets.length - 1] ?? 0, niceUp(budgetDaily * 1.5));
  return {
    platforms: plats,
    split,
    spend,
    minTotal,
    currency,
    belowMin: budgetDaily < minTotal,
    presets,
    /** Whole units, a slider step of 0.19 would be unusable and unreadable. */
    sliderMin: Math.ceil(minTotal),
    sliderMax: Math.max(Math.ceil(minTotal) + 1, sliderMax),
    sliderStep: Math.max(1, Math.round(sliderMax / 100)),
    /** e.g. "Meta $25/day · Google $25/day" */
    splitLabel: plats.length
      ? plats.map((p) => `${PLATFORM_LABEL[p]} ${money(split[p], currency)}/day`).join(" · ")
      : "No platform on this plan yet",
  };
}

// ── the live targeting summary ──────────────────────────────────────────────────

export type TargetingState = {
  radiusMiles: number;
  durationDays: number;
  budgetDaily: number;
  ageBrackets: string[];
  gender: string;
  interests: string[];
  keywords: string[];
  platforms: string[];
  /** The plan's `budgetCurrency`. Absent/null = the legacy implicit-dollars assumption. */
  currency?: string | null;
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function listPhrase(items: string[]): string {
  return items.join(", ");
}

/**
 * One plain-English sentence describing the campaign as it is RIGHT NOW.
 *
 * Every input is live form state, so moving any slider changes the output immediately -
 * which is the fix for "increasing the radius doesn't update the targeting note".
 */
export function buildTargetingSummary(s: TargetingState): string {
  const who = s.gender === "male" ? "Men" : s.gender === "female" ? "Women" : "People";
  const age = describeAge(s.ageBrackets);
  // parse-only: our own age label from describeAge
  const parts: string[] = [age.startsWith("All adults") ? `${who} 18+` : `${who} aged ${age}`];

  parts.push(`within ${plural(s.radiusMiles, "mile", "miles")} of your business`);
  if (s.interests.length) parts.push(`interested in ${listPhrase(s.interests)}`);
  if (s.keywords.length) parts.push(`searching ${listPhrase(s.keywords)}`);

  const plats = billingPlatforms(s.platforms);
  const where = plats.length ? plats.map((p) => PLATFORM_LABEL[p]).join(" + ") : "no platform selected";
  const spend = projectedSpend(s.budgetDaily, s.durationDays, plats);
  parts.push(
    `on ${where} for ${plural(s.durationDays, "day", "days")} at ${money(s.budgetDaily, s.currency)}/day combined (about ${money(spend.expected, s.currency)} total)`,
  );

  return `${parts.join(" · ")}.`;
}

// ── creative limits ─────────────────────────────────────────────────────────────

export type CreativeField = "headline" | "primaryText" | "description";
export type CreativeLike = { platform?: string; headline?: string; primaryText?: string; description?: string };

/**
 * The character limit that applies to one field of one creative.
 *
 * Google responsive search ads have no "primary text", both body fields land in a
 * DESCRIPTION slot (90 chars), so that's what we hold them to.
 */
export function fieldLimit(surface: string | undefined, field: CreativeField): number {
  if (platformKeyOf(surface) === "google") {
    return field === "headline" ? CREATIVE_LIMITS.google.headline.max : CREATIVE_LIMITS.google.description.max;
  }
  if (field === "headline") return CREATIVE_LIMITS.meta.headline.max;
  if (field === "primaryText") return CREATIVE_LIMITS.meta.primaryText.max;
  return CREATIVE_LIMITS.meta.description.max;
}

/** Name the field the way the owner will see it in the console they're pasting into. */
export function fieldLabel(surface: string | undefined, field: CreativeField): string {
  const google = platformKeyOf(surface) === "google";
  if (field === "headline") return "Headline";
  if (field === "primaryText") return google ? "Description" : "Primary text";
  return google ? "Second description" : "Description";
}

/** How many characters over the limit, or 0. */
export function overBy(text: string | undefined, limit: number): number {
  return Math.max(0, (text ?? "").length - limit);
}

const nonEmpty = (v?: string) => Boolean((v ?? "").trim());

/**
 * How bad a problem actually is, because the two platforms disagree, sharply.
 *
 * Google's limits are ENFORCED: an over-long headline is rejected at upload and the ad
 * never runs. Meta's are DISPLAY thresholds: the copy uploads fine and gets cut off in
 * feed. Rendering both as the same red "limit exceeded" made a perfectly launchable plan
 * look broken, the founder hit it on 3 of 4 real creatives, all of them Meta.
 */
export type IssueSeverity = "blocker" | "advisory";

export type PlanIssue = {
  /** Stable identity, so React keys (and tests) don't depend on the wording. */
  id: string;
  severity: IssueSeverity;
  message: string;
};

/**
 * Everything wrong with the copy, in the order it's worth fixing.
 *
 * Google additionally refuses to assemble a responsive search ad without enough assets
 * to rotate, 3 headlines and 2 descriptions is the floor, and it IS a rejection.
 */
export function creativeIssues(creatives: CreativeLike[]): PlanIssue[] {
  const out: PlanIssue[] = [];

  creatives.forEach((c, i) => {
    const key = platformKeyOf(c.platform);
    (["headline", "primaryText", "description"] as CreativeField[]).forEach((f) => {
      const limit = fieldLimit(c.platform, f);
      const over = overBy(c[f], limit);
      if (over <= 0) return;
      const label = fieldLabel(c.platform, f).toLowerCase();
      out.push({
        id: `over:${i}:${f}`,
        severity: key === "google" ? "blocker" : "advisory",
        message: key === "google"
          ? `Ad ${i + 1}: ${label} is ${over} over Google's ${limit}-character limit, Google rejects it at upload.`
          : `Ad ${i + 1}: ${label} runs ${over} past Meta's ${limit}-character display width, so it gets cut off in feed. It still uploads.`,
      });
    });
  });

  const google = creatives.filter((c) => platformKeyOf(c.platform) === "google");
  if (google.length) {
    const headlines = google.filter((c) => nonEmpty(c.headline)).length;
    const minHeadlines = CREATIVE_LIMITS.google.headline.minCount;
    if (headlines < minHeadlines) {
      out.push({
        id: "google:headlines",
        severity: "blocker",
        message: `Google needs at least ${minHeadlines} headlines to build a search ad, you have ${headlines}.`,
      });
    }
    // Either body field fills a Google description slot.
    const descriptions = google.filter((c) => nonEmpty(c.primaryText) || nonEmpty(c.description)).length;
    const minDescriptions = CREATIVE_LIMITS.google.description.minCount;
    if (descriptions < minDescriptions) {
      out.push({
        id: "google:descriptions",
        severity: "blocker",
        message: `Google needs at least ${minDescriptions} descriptions, you have ${descriptions}.`,
      });
    }
  }

  return out;
}

export type PlanIssueInput = {
  creatives: CreativeLike[];
  customNote?: string | null;
  radiusMiles: number;
};

/** Everything the warnings panel shows, from one call. */
export function planIssues(input: PlanIssueInput): PlanIssue[] {
  return creativeIssues(input.creatives);
}

// ── "Fix it all" ────────────────────────────────────────────────────────────────

/**
 * Cut `text` down to `limit` WITHOUT stranding half a word.
 *
 * A hard `.slice(0, 30)` is what the launch payload does, and on a headline it produces
 * "Affordable Family Dentistr", which is worse than the problem. So we back up to the
 * last whitespace and drop any separator left dangling at the end (a lone comma, an
 * ampersand, an em dash). Terminal punctuation (`.` `!` `?`) is kept: it reads as a
 * finished sentence, not as debris.
 *
 * The one escape hatch is a single unbroken word longer than the whole limit, there is
 * no boundary to back up to, so a hard slice is all there is.
 */
export function trimToLimit(text: string | undefined | null, limit: number): string {
  const t = String(text ?? "").trim();
  if (t.length <= limit) return t;

  const hard = t.slice(0, limit);
  // Only back up when the cut lands INSIDE a word. If the next character is a space or
  // punctuation the last word is already whole, and losing it would be its own bug:
  // "Special Offer for New Patients!" is 31 chars, so all that's over is the "!", and
  // an over-eager trim turned that into "Special Offer for New".
  // parse-only: word boundary of an over-limit ad field
  const midWord = !/[\s.,;:!?…'"“”‘’()[\]{}\-–—/\\&|+*]/.test(t.charAt(limit) || " ");
  // parse-only: word boundary of an over-limit ad field
  const clean = midWord ? hard.replace(/\s+\S*$/, "") : hard;
  const candidate = clean.trim() || hard;

  // parse-only: word boundary of an over-limit ad field
  const tidied = candidate.replace(/[\s,;:&/|+\-–—]+$/, "").trim();
  return tidied || candidate.trim();
}

export type PlanFixInput = PlanIssueInput & { businessName: string };
export type PlanFixResult = {
  creatives: CreativeLike[];
  customNote: string;
  /** Plain-English list of what moved, for the toast. Empty ⇒ nothing needed fixing. */
  changes: string[];
};

/**
 * Resolve every issue `planIssues` reports, and NOTHING else.
 *
 * Deliberately not a "clean up the plan" pass: a field that's within its limit is
 * returned byte-identical, because the owner wrote it and an editor that quietly
 * rewrites compliant copy is one nobody trusts twice. Pure, so the component just
 * swaps the result into form state and lets the owner keep editing before Save.
 */
export function fixPlanIssues(input: PlanFixInput): PlanFixResult {
  const changes: string[] = [];

  // 1 ── over-limit copy, trimmed on a word boundary.
  const list: CreativeLike[] = input.creatives.map((c, i) => {
    let next = c;
    (["headline", "primaryText", "description"] as CreativeField[]).forEach((f) => {
      const limit = fieldLimit(c.platform, f);
      if (overBy(next[f], limit) <= 0) return;
      next = { ...next, [f]: trimToLimit(next[f], limit) };
      changes.push(`trimmed ad ${namePossessive(i + 1)} ${fieldLabel(c.platform, f).toLowerCase()}`);
    });
    return next;
  });

  // Too few Google assets is not padded with made-up copy (the owner, 10-05): planIssues still
  // names what is short, and the owner or the crew writes it.

  // The owner's note is never read or rewritten (rule 14): it goes back as he wrote it.
  return { creatives: list, customNote: String(input.customNote ?? ""), changes };
}

/**
 * The change list, grouped into one short sentence for the toast.
 *
 * Enumerating every change ("trimmed ad 1's headline, trimmed ad 2's description, …")
 * ran to ~280 characters on a real plan, which on a 375px screen is a wall of text
 * covering the page it's describing. The per-item detail is already visible in the
 * fields themselves, the toast only has to say what KIND of thing happened.
 */
export function summarizeFixes(changes: string[]): string {
  // parse-only: our own change-list entries
  const trimmed = changes.filter((c) => c.startsWith("trimmed")).length;
  // parse-only: our own change-list entries
  const noted = changes.find((c) => c.startsWith("updated your note"));

  const parts: string[] = [];
  if (trimmed) parts.push(`Shortened ${plural(trimmed, "field", "fields")} that ran over the limit`);
  if (noted) parts.push(noted);
  // Nothing matched the known shapes, fall back to the raw list rather than say nothing.
  if (!parts.length) return `${changes.join(", ")}.`;
  return `${parts.join(", ")}.`;
}

// ── shared bits of UI ───────────────────────────────────────────────────────────

/**
 * A tappable choice. Design rule from the founder, same as the microsite editor:
 * **choosable, not typed**, and big enough to hit on a phone (≥36px).
 */
export function Chip({
  on, onClick, children, className, title,
}: { on: boolean; onClick: () => void; children: React.ReactNode; className?: string; title?: string }) {
  return (
    <button
      type="button" onClick={onClick} title={title} aria-pressed={on}
      className={cn(
        "min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium tabular-nums transition",
        on
          ? "border-primary bg-primary/10 text-primary"
          : "border-border text-muted-foreground hover:text-foreground hover:border-primary/40",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Live character count against a platform limit, amber as it gets close, red when over. */
export function CharCount({ value, limit }: { value?: string; limit: number }) {
  const n = (value ?? "").length;
  const over = n - limit;
  return (
    <span
      className={cn(
        "text-[10px] tabular-nums",
        over > 0 ? "font-semibold text-destructive" : n > limit * 0.85 ? "text-amber-500" : "text-muted-foreground",
      )}
    >
      {n}/{limit}
      {over > 0 ? ` · ${over} over` : ""}
    </span>
  );
}
