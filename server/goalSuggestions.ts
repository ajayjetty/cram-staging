/**
 * Which goals should THIS business start, and why.
 *
 * WHY THIS EXISTS
 *
 * The goal picker offered five identical tiles to every business and a text box. That asks
 * the owner to diagnose their own business before the crew has said anything, which is the
 * one job they hired it for. A dentist with 8 lapsed patients and a venue invisible to every
 * AI engine got the same five tiles in the same order.
 *
 * So the picker leads with a RECOMMENDATION, drawn from what the crew already knows.
 *
 * ⚠️ THE RULE: a goal may only be recommended with a real, checkable sentence attached.
 * "Fill my quiet days" cannot be justified from anything we measure, we have no booking
 * density, so it is never recommended, only offered as a tile. A recommendation the owner
 * cannot verify is just a tile with extra confidence, and the moment one of these reasons is
 * wrong the other four stop being believed.
 */
import { getCustomersByBusinessId } from "./db";
import { observationsFor } from "./observations";
import { marketPositionFor } from "./marketPosition";
import { soft } from "./_core/soft";

export type GoalSuggestion = {
  /** The DemoPlan key this recommends. */
  key: string;
  /** The goal title shown; the goal is created by its plan key (createGoal's preset). */
  title: string;
  /** What the tile says. */
  label: string;
  /** The evidence, in the owner's own numbers. Shown under the label. */
  why: string;
  /** Higher wins when more than two qualify. */
  weight: number;
};

type SuggestBiz = {
  id: number;
  name: string;
  industry: string;
  website?: string | null;
  phone?: string | null;
  knowledgeBase?: string | null;
  geoScore?: number | null;
  winbackLapseDays?: number | null;
};

/** How many days without a visit counts as lapsed, when the owner hasn't set their own. */
const DEFAULT_LAPSE_DAYS = 90;

/**
 * Customers who have not been back within the owner's own threshold.
 *
 * Deliberately simpler than the Retention page's `computeWinback` (which also reads
 * appointments and excludes anyone already re-booked): this only needs a COUNT to justify a
 * recommendation, and reading the customer list alone keeps the picker fast. It can only
 * under-count, never over-count, which is the safe direction for a claim we put on screen.
 */
export function countLapsed(
  customers: Array<{ lastVisitDate?: Date | string | null }>,
  lapseDays: number,
  now = Date.now(),
): number {
  const cutoff = now - lapseDays * 864e5;
  return customers.filter((c) => {
    const seen = c.lastVisitDate;
    if (!seen) return false; // never visited is a different play — that's not a win-back
    const t = new Date(seen as string).getTime();
    return !Number.isNaN(t) && t < cutoff;
  }).length;
}

/**
 * Pick the strongest suggestions, dropping any goal the owner is already running.
 *
 * ⚠️ Matched on the PLAN KEY a running goal carries, typed (missions.presetKey, G3.15b), never on its title: titles drift
 * ("Rank on SEO" after the preset was renamed), and a title equal to a plan's title is not the plan. A goal made with no key
 * is a custom goal and holds back no suggestion.
 */
export function rankSuggestions(
  found: GoalSuggestion[],
  activePlanKeys: Array<string | null | undefined>,
  /** Every suggestion unless a caller asks for fewer. */
  max?: number,
): GoalSuggestion[] {
  const running = new Set(activePlanKeys.filter((k): k is string => !!k));
  return found
    // parse-only: membership in a typed list of ids, keys or enum values
    .filter((s) => !running.has(s.key))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, max);
}

/**
 * The recommendations for this business, strongest first.
 *
 * Every lookup is already cached elsewhere (observations, market position), so opening the
 * picker costs nothing the dashboard has not already paid for. Fails soft to an empty list -
 * the tiles are still there, and a picker with no recommendation is merely the old picker.
 */
export async function recommendGoals(
  biz: SuggestBiz,
  /** The plan keys of the goals he is running (missions.presetKey). */
  activePlanKeys: Array<string | null | undefined> = [],
): Promise<GoalSuggestion[]> {
  const [obs, customers, market] = await Promise.all([
    soft(observationsFor(biz as never), [], "suggest:observations"),
    soft(getCustomersByBusinessId(biz.id), [], "suggest:customers"),
    soft(marketPositionFor(biz as never), null, "suggest:market"),
  ]);

  const out: GoalSuggestion[] = [];
  const has = (k: string) => obs.some((o) => o.key === k);

  // ── Win back regulars, the count IS the argument ──────────────────────────
  const lapsed = countLapsed(customers as never, biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS);
  if (lapsed >= 3) {
    out.push({
      key: "win_back",
      title: "Win back regulars",
      label: "Win back regulars",
      why: `${lapsed} customer${lapsed === 1 ? "" : "s"} haven't been back in over ${biz.winbackLapseDays ?? DEFAULT_LAPSE_DAYS} days.`,
      // A known name who already paid you once outranks a stranger, so this leads when it fires.
      weight: 90 + Math.min(lapsed, 20),
    });
  }

  // ── Improve SEO, two independent signals, whichever is true ───────────────
  const selfRow = market?.table?.rows?.find((r) => r.isSelf);
  const rivals = (market?.table?.rows ?? []).filter((r) => !r.isSelf);
  // Rule 4: a review count not on file is left out of the average (and the number left out is said), never 0;
  // his own count not on file makes no comparison.
  const counted = rivals.map((r) => r.reviewCount).filter((n): n is number => n != null);
  const rivalsLeftOut = rivals.length - counted.length;
  const avgRivalReviews = counted.length
    ? Math.round(counted.reduce((a, n) => a + n, 0) / counted.length)
    : 0;
  const myReviews = selfRow?.reviewCount ?? null;

  if (has("geo:missing-engines") || has("geo:never-audited")) {
    const o = obs.find((x) => x.key === "geo:missing-engines" || x.key === "geo:never-audited");
    out.push({
      key: "rank_seo",
      title: "Improve SEO",
      label: "Improve SEO",
      why: o?.noticed ?? "AI search engines can't find you yet.",
      weight: 85,
    });
  } else if (avgRivalReviews > 0 && myReviews != null && myReviews < avgRivalReviews * 0.6) {
    out.push({
      key: "rank_seo",
      title: "Improve SEO",
      label: "Improve SEO",
      why: `You have ${myReviews} review${myReviews === 1 ? "" : "s"}; the businesses nearby average ${avgRivalReviews}${rivalsLeftOut ? ` (${rivalsLeftOut} with no review count on file left out)` : ""}.`,
      weight: 80,
    });
  }

  // ── Get me more customers, when the list itself is the bottleneck ─────────
  if (customers.length > 0 && customers.length < 25) {
    out.push({
      key: "more_customers",
      title: "Get me more customers",
      label: "Get me more customers",
      why: `You have ${customers.length} customer${customers.length === 1 ? "" : "s"} on file, a small list caps every campaign before it starts.`,
      weight: 70,
    });
  } else if (has("customers:no-emails")) {
    const o = obs.find((x) => x.key === "customers:no-emails");
    out.push({
      key: "more_customers",
      title: "Get me more customers",
      label: "Get me more customers",
      why: o?.noticed ?? "Most of your customers have no email on file.",
      weight: 68,
    });
  }

  // ⚠️ NOTE the absence of `quiet_days`. Filling empty hours is a real goal and it stays on
  // the tiles, but nothing we measure tells us WHICH hours are quiet, and "your Tuesdays
  // look empty" invented from no booking data is exactly the kind of confident wrongness
  // that makes an owner stop trusting the other recommendations. It earns a recommendation
  // the day we read booking density, and not before.

  return rankSuggestions(out, activePlanKeys);
}
