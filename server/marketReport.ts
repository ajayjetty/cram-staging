// The whole picture, assembled as a report rather than a list of alarms.
//
// Every part of this already existed, competitor table, density, demographics, the GEO
// audit, but it was being emitted as loose bullets. An owner asking "run a geo analysis
// on my business" expects what a consultant would hand them: sections, a named league
// table, the local picture, and a single takeaway with an offer to act on it.
//
// This composes those pieces. It computes nothing new and fetches nothing new; it is
// purely the arrangement, which is why it's a pure function over already-loaded parts and
// can be tested without touching a network.

import type { CompetitorTable, DensityPicture } from "./competitorTable";
import type { Demographics, NeighbourhoodNote } from "./demographics";

export type ReportSection = {
  /** Heading, in the owner's language. */
  title: string;
  /** Short framing line, or "" when the rows speak for themselves. */
  intro: string;
  /** Bullet lines. Each states a fact with its numbers. */
  points: string[];
};

export type MarketReport = {
  businessName: string;
  address: string | null;
  sections: ReportSection[];
  /** The league table, rendered as a real table by the client. */
  table: CompetitorTable | null;
  /** The single most useful sentence in the whole report. */
  takeaway: string;
  /** What we're offering to do about it, the close. */
  nextStep: { label: string; prompt: string } | null;
  /**
   * The other half of the close: turn the whole report into a sequenced plan.
   *
   * A report that ends on one fix leaves the owner to work out the rest themselves, and
   * they shouldn't have to type "give me an action plan based on the above", which is
   * exactly what happened, and what then triggered an unrequested landing page.
   */
  planStep: { label: string; prompt: string };
  /** Required verbatim wherever Census figures appear. */
  attribution: string | null;
};

export type ReportInput = {
  businessName: string;
  address: string | null;
  /** What to call this trade in prose, "dental practices", "restaurants". */
  peerLabel: string;
  table: CompetitorTable | null;
  density: DensityPicture | null;
  demographics: Demographics | null;
  neighbourhood: NeighbourhoodNote[];
  /** Latest GEO audit figures, when one has run. */
  geo: {
    score: number;
    chatgpt?: string | null;
    perplexity?: string | null;
    googleAi?: string | null;
    quickWins?: string[];
  } | null;
  censusAttribution: string;
};

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * Assemble the report.
 *
 * A section is omitted entirely when we have nothing real for it, an empty "Demographics"
 * heading is worse than no heading, because it implies we looked and found nothing rather
 * than that we can't see it (non-US address, no key).
 */
export function buildMarketReport(input: ReportInput): MarketReport {
  const sections: ReportSection[] = [];

  // ── Where they sit ────────────────────────────────────────────────────────
  if (input.density) {
    const points = [input.density.summary];
    if (input.density.closest.length) {
      points.push(
        `Nearest: ${input.density.closest
          .map((c) => `${c.name} (${c.distanceMiles} mi ${c.bearing})`)
          .join(", ")}.`,
      );
    }
    if (input.density.withinMile > input.density.withinHalfMile) {
      points.push(`${input.density.withinMile} within a mile in total.`);
    }
    sections.push({
      title: "Local competitive landscape",
      intro: input.address ? `Around ${input.address}.` : "",
      points,
    });
  }

  // ── Who lives there ───────────────────────────────────────────────────────
  if (input.neighbourhood.length && input.demographics) {
    const d = input.demographics;
    const head: string[] = [];
    if (d.population != null) head.push(`Population ${d.population.toLocaleString("en-US")}`);
    if (d.medianAge != null) head.push(`median age ${d.medianAge}`);
    if (d.medianHouseholdIncome != null) head.push(`median household income ${money(d.medianHouseholdIncome)}`);
    sections.push({
      title: `Who lives around ${d.zip}`,
      intro: head.length ? `${head.join(", ")}.` : "",
      // The note plus its implication, because the implication is the useful half.
      points: input.neighbourhood.map((n) => `${n.text} ${n.soWhat}`),
    });
  }

  // ── Whether AI search can see them ────────────────────────────────────────
  if (input.geo) {
    const engines = [
      ["ChatGPT", input.geo.chatgpt],
      ["Perplexity", input.geo.perplexity],
      ["Google AI", input.geo.googleAi],
    ].filter(([, v]) => !!v) as Array<[string, string]>;
    const points: string[] = [];
    if (engines.length) points.push(engines.map(([e, v]) => `${e}: ${v}`).join(" · "));
    for (const w of input.geo.quickWins ?? []) points.push(w);
    sections.push({
      title: "AI search visibility",
      intro: `Visibility score ${input.geo.score}/100.`,
      points,
    });
  }

  // ── The takeaway ──────────────────────────────────────────────────────────
  // Ordered by what an owner can move fastest, not by which section came first.
  let takeaway = "";
  let nextStep: MarketReport["nextStep"] = null;

  if (input.table && input.table.reviewGap > 0) {
    takeaway = input.table.takeaway;
    nextStep = {
      label: "Close the review gap",
      prompt: "help me close the review gap with the market leader. Ask my customers for reviews",
    };
  } else if (input.geo && input.geo.score < 50) {
    takeaway = `AI search barely sees you: ${input.geo.score}/100. ${input.geo.quickWins?.[0] ?? ""}`.trim();
    nextStep = { label: "Fix my AI visibility", prompt: "help me get found by AI search engines" };
  } else if (input.table) {
    takeaway = input.table.takeaway;
    nextStep = { label: "Use this in my marketing", prompt: "put my rating and reviews front and centre in my marketing" };
  }

  return {
    businessName: input.businessName,
    address: input.address,
    sections,
    table: input.table,
    takeaway,
    nextStep,
    // Worded as a request for a PLAN that says not to build anything yet, so the loop reads
    // it that way (the old planner's word guard for it went in Improvement 35).
    planStep: {
      label: "Build me a plan from this",
      prompt: "give me an action plan based on this market analysis, what should I do, in what order? Don't build anything yet.",
    },
    // Only claim the attribution obligation when we actually used Census data.
    attribution: input.neighbourhood.length ? input.censusAttribution : null,
  };
}
