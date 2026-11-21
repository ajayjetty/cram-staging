// How this business actually stands against the ones around it.
//
// Everything the crew knew until now came from INSIDE Cram, customers we hold,
// campaigns we sent, posts we drafted. So "where can I improve?" could only ever be
// answered with our own backlog plus SEO boilerplate. It never knew the business.
//
// The businesses next door are public information: Google lists their rating, how many
// people reviewed them, and whether they have a website. That's enough to say something an
// owner can't get from a chatbot and can immediately verify:
//
//   "You're rated 3.0★ across 5 reviews. The eight nearest dental practices average 4.6★
//    across 213. That gap is why you're not in the map pack, and it's fixable."
//
// Not SEO advice. A measurement, in their own market, with the arithmetic shown.
//
// ⚠️ Comparative claims are the easiest thing to get embarrassingly wrong, so the rules
// here are conservative: no claim without enough competitors to be meaningful, no claim
// from unrated businesses, and the business itself is never counted in its own benchmark.

export type Competitor = {
  name: string;
  /** Google rating, or null when nobody has rated them. */
  rating: number | null;
  /** Google review count, or null when it is not on file (build-1031 Rule 4: never read as 0). */
  reviewCount: number | null;
};

export type MarketInput = {
  self: {
    name: string;
    rating: number | null;
    reviewCount: number | null;
    hasWebsite: boolean;
  };
  competitors: Competitor[];
  /** What to call this kind of business in prose, e.g. "dental practices". */
  peerLabel: string;
};

export type MarketFinding = {
  key: string;
  /** The measurement, stated with the numbers that produced it. */
  finding: string;
  /** What it costs them. */
  soWhat: string;
  severity: "urgent" | "opportunity";
  weight: number;
};

export type MarketPosition = {
  /** Rated peers we could actually compare against. */
  sampleSize: number;
  peerMedianRating: number | null;
  peerMedianReviews: number | null;
  /** 1 = best rated in the sample. Null when we can't rank them fairly. */
  ratingRank: number | null;
  findings: MarketFinding[];
  /** The named league table an owner can act on, see server/competitorTable.ts. */
  table?: CompetitorTable | null;
  /** Who is physically closest, and in which direction. */
  density?: DensityPicture | null;
};

/** Fewer than this and "the practices near you" is not a claim worth making. */
const MIN_SAMPLE = 3;

const median = (nums: number[]): number | null => {
  if (!nums.length) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function analyseMarketPosition(input: MarketInput): MarketPosition {
  const { self, peerLabel } = input;

  // Never benchmark a business against itself, Places returns the owner's own listing in
  // its own category search, which would drag the comparison toward "you're average".
  const peers = input.competitors.filter(
    // resolver-ok: a business on Google Places against his own business's name, not a record of his
    (c) => c.name.trim().toLowerCase() !== self.name.trim().toLowerCase(),
  );
  const rated = peers.filter((c) => typeof c.rating === "number" && c.rating > 0);
  const sampleSize = rated.length;

  const peerMedianRating = median(rated.map((c) => c.rating as number));
  // A peer's review count not on file is left out of the median, never counted as none (build-1031 Rule 4).
  const peerMedianReviews = median(rated.filter((c) => c.reviewCount != null).map((c) => c.reviewCount as number));

  const findings: MarketFinding[] = [];
  const enough = sampleSize >= MIN_SAMPLE;

  // Where they sit on rating, among rated peers.
  let ratingRank: number | null = null;
  if (enough && typeof self.rating === "number" && self.rating > 0) {
    const better = rated.filter((c) => (c.rating as number) > (self.rating as number)).length;
    ratingRank = better + 1;
  }

  if (enough && peerMedianRating != null && typeof self.rating === "number" && self.rating > 0) {
    const gap = round1(peerMedianRating - self.rating);
    if (gap >= 0.3) {
      findings.push({
        key: "market:rating-below-peers",
        finding: `You're rated ${round1(self.rating)}★. The ${sampleSize} nearest ${peerLabel} sit at ${round1(peerMedianRating)}★. You're ${gap}★ behind, ${ratingRank ? `${ratingRank}${ordinal(ratingRank)} of ${sampleSize + 1}` : "near the bottom"}.`,
        soWhat: "Rating is the first filter people apply, and it's the one thing you can move without spending anything.",
        severity: "urgent",
        weight: 92,
      });
    } else if (gap <= -0.3) {
      // Being AHEAD is worth saying too, it's a selling point they aren't using.
      findings.push({
        key: "market:rating-above-peers",
        finding: `You're rated ${round1(self.rating)}★ against ${round1(peerMedianRating)}★ for the ${sampleSize} nearest ${peerLabel}. You're the better-rated option.`,
        soWhat: "That's your strongest claim and it isn't on your website, your ads, or your posts.",
        severity: "opportunity",
        weight: 66,
      });
    }
  }

  // Review VOLUME is a separate problem from rating: a 5.0★ from four people loses to a
  // 4.5★ from four hundred, both in the map pack and in a stranger's head.
  if (enough && peerMedianReviews != null && peerMedianReviews >= 10) {
    if (self.reviewCount != null && self.reviewCount < peerMedianReviews / 2) {
      findings.push({
        key: "market:thin-review-volume",
        finding: `You have ${self.reviewCount} review${self.reviewCount === 1 ? "" : "s"}. The ${peerLabel} around you have ${Math.round(peerMedianReviews)} on average.`,
        soWhat: "Volume decides who shows up in the map pack, a great rating on a handful of reviews doesn't rank.",
        severity: "urgent",
        weight: 88,
      });
    }
  }

  // A competitor with no website is normal; the OWNER having none is a hole, and it's
  // sharper when we can say how many of their neighbours do have one.
  if (!self.hasWebsite) {
    findings.push({
      key: "market:no-website",
      finding: `You have no website on file${enough ? `, competing against ${sampleSize} ${peerLabel} nearby` : ""}.`,
      soWhat: "Everything else, ads, AI search, a landing page, needs somewhere to send people.",
      severity: "urgent",
      weight: 90,
    });
  }

  return { sampleSize, peerMedianRating, peerMedianReviews, ratingRank, findings: findings.sort((a, b) => b.weight - a.weight) };
}

function ordinal(n: number): string {
  if (n % 100 >= 11 && n % 100 <= 13) return "th";
  return ["th", "st", "nd", "rd"][n % 10] ?? "th";
}

// ── Loading ─────────────────────────────────────────────────────────────────

import { textSearchBusinesses, placeDetails } from "./places";
import { locationHint, industryLabel } from "./businessContext";
import { resolveVertical } from "./verticals";
import { compareByReviews } from "./competitorEdge";
import { buildCompetitorTable, describeDensity, type CompetitorTable, type DensityPicture } from "./competitorTable";
import { optionalRead } from "./notRead";

/**
 * Cached per business for a day.
 *
 * ⚠️ This costs one Places search plus (when we have a place id) one details call, and a
 * high street does not change between lunch and dinner. Without the cache, every growth
 * question an owner asked would re-bill both, the same mistake the partner carousel made
 * before it was capped.
 */
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const cache = new Map<number, { at: number; value: MarketPosition | null }>();

export async function marketPositionFor(biz: {
  id: number;
  name: string;
  industry: string;
  vertical?: string | null;
  address?: string | null;
  website?: string | null;
  googlePlaceId?: string | null;
  /** The profile's own figures, used when no place is linked (Bug 32). */
  googleRating?: string | number | null;
  googleReviewCount?: number | null;
}): Promise<MarketPosition | null> {
  const hit = cache.get(biz.id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  let value: MarketPosition | null = null;
  let edgeError = "";
  try {
    const v = resolveVertical(biz as any);
    const label = v.key === "generic" ? industryLabel(biz.industry) : v.label;
    // No usable address → no market read AT ALL. This used to fall back to searching
    // Places for "<trade> in nearby", which searches from nowhere in particular and
    // returns arbitrary businesses (live: SBDC offices) that were then shown to a
    // brand-new owner as their named competitor table, on their very first turn. An
    // unknown neighbourhood is an unknown, not a license to invent one.
    const city = locationHint(biz.address);
    if (!city) {
      cache.set(biz.id, { at: Date.now(), value: null });
      return null;
    }

    // Their own public numbers. Falls back to whatever the profile holds if we have no
    // place id, a comparison against an unknown self is skipped, not guessed.
    let selfRating: number | null = null;
    let selfReviews: number | null = null;
    let selfKnown = false;
    // Fetched ONCE and reused for the review comparison below. The first version called
    // this twice, same place id, same billed Atmosphere lookup, for the rating and then
    // again for the review text.
    const selfDetail = biz.googlePlaceId ? await placeDetails(biz.googlePlaceId).catch((e) => optionalRead("Google's own place details", e)) ?? null : null;
    if (selfDetail) {
      const r = parseFloat(selfDetail.rating ?? "");
      selfRating = Number.isFinite(r) ? r : null;
      selfReviews = selfDetail.reviewCount ?? null;
      selfKnown = selfReviews != null;
    }

    // One search for the businesses an owner is genuinely compared against: same trade,
    // same town. Not "competitors" in a strategic sense, just the listings a customer
    // sees next to theirs.
    const nearby = await textSearchBusinesses(`${label} in ${city}`);
    if (!nearby.length) {
      cache.set(biz.id, { at: Date.now(), value: null });
      return null;
    }

    /**
     * THEIR OWN COUNT WHEN THERE IS NO PLACE ID, WHICH THE CODE NEVER READ (Bug 32).
     *
     * With no place id the count stayed 0, so the coworking account, whose profile says
     * 64 Google reviews at 4.8, was told "you have 0 reviews" beside a rival's 140, and
     * the 0 won everywhere downstream (`selfRow?.reviewCount ?? biz.googleReviewCount`).
     * Now: their own row in this same search, when the names match; else the figures on
     * the profile; else nothing is claimed about their count at all.
     */
    if (!selfKnown) {
      // resolver-ok: a business on Google Places against his own business's name, not a record of his
      const own = nearby.find((n) => n.name.trim().toLowerCase() === biz.name.trim().toLowerCase());
      const profileRating = parseFloat(String(biz.googleRating ?? ""));
      if (own && (own.reviewCount != null || parseFloat(own.rating) > 0)) {
        selfRating = parseFloat(own.rating) || null;
        selfReviews = own.reviewCount ?? null;
        selfKnown = selfReviews != null;
      } else if (typeof biz.googleReviewCount === "number" || (Number.isFinite(profileRating) && profileRating > 0)) {
        selfRating = Number.isFinite(profileRating) && profileRating > 0 ? profileRating : null;
        selfReviews = biz.googleReviewCount ?? null;
        selfKnown = selfReviews != null;
      }
    }

    value = analyseMarketPosition({
      self: { name: biz.name, rating: selfRating, reviewCount: selfReviews, hasWebsite: !!biz.website },
      competitors: nearby.map((n) => ({
        name: n.name,
        rating: parseFloat(n.rating) || null,
        reviewCount: n.reviewCount ?? null,
      })),
      peerLabel: `${label}${label.endsWith("s") ? "" : "s"}`,
    });

    // The named league table and the density picture. Both are pure computation over the
    // SAME search response, no extra calls, and they're what turns "you're 0.3★ behind
    // the median" into something an owner can act on: a rival's name and a review gap.
    // resolver-ok: a business on Google Places against his own business's name, not a record of his
    const selfLoc = nearby.find((n) => n.name.trim().toLowerCase() === biz.name.trim().toLowerCase());
    // Their own count unknown: no standing table and no "you have 0 reviews". A table
    // with a guessed zero on the owner's row is the wrong answer this block exists to stop.
    if (!selfKnown) value.findings = value.findings.filter((f) => f.key !== "market:thin-review-volume");
    // The table ranks by review count: a business whose count is not on file is not placed in it (Rule 4).
    value.table = selfKnown && selfReviews != null
      ? buildCompetitorTable(
          { name: biz.name, rating: selfRating, reviewCount: selfReviews },
          nearby.flatMap((n) => (n.reviewCount != null ? [{ name: n.name, rating: parseFloat(n.rating) || null, reviewCount: n.reviewCount }] : [])),
        )
      : null;
    value.density = describeDensity(
      { name: biz.name, lat: selfLoc?.lat ?? null, lng: selfLoc?.lng ?? null },
      nearby.map((n) => ({ name: n.name, lat: n.lat, lng: n.lng })),
      `${label}${label.endsWith("s") ? "" : "s"}`,
    );

    // WHY they're ahead. Only worth asking when we've established that they ARE ahead -
    // and capped at the two best-rated rivals, because each one is another paid Places
    // call and the third adds little the first two didn't already show.
    if (value.findings.some((f) => f.key === "market:rating-below-peers") && selfReviews != null && selfReviews > 0) {
      try {
        const rivals = nearby
          // resolver-ok: a business on Google Places against his own business's name, not a record of his
          .filter((n) => n.name.trim().toLowerCase() !== biz.name.trim().toLowerCase())
          // rule4-ok: SORT and filter keys only; this runs only when their rating is on file (rating-below-peers), and a count not on file sorts last.
          .filter((n) => (parseFloat(n.rating) || 0) > (selfRating ?? 0))
          // rule4-ok: SORT key only; a count not on file sorts last, it is never said.
          .sort((a, b) => (b.reviewCount ?? 0) - (a.reviewCount ?? 0))
          .slice(0, 2);

        const rivalDetails = await Promise.all(rivals.map((r) => placeDetails(r.placeId).catch((e) => optionalRead("a nearby rival's Google details", e))));

        const edge = await compareByReviews(
          { name: biz.name, rating: selfRating, reviews: selfDetail?.reviews ?? [] },
          rivalDetails
            .filter((d): d is NonNullable<typeof d> => !!d)
            .map((d) => ({ name: d.name, rating: parseFloat(d.rating) || null, reviews: d.reviews ?? [] })),
        );

        if (edge) {
          value.findings.push({
            key: "market:competitor-edge",
            finding: edge.summary,
            soWhat: "It's the specific thing to fix or to start saying, not a general push to 'improve service'.",
            severity: "opportunity",
            weight: 86,
          });
          value.findings.sort((a, b) => b.weight - a.weight);
        }
      } catch (e: any) {
        // The direct error is a finding of its own (the owner, 10-05), never a silently missing one,
        // and this reading is not kept for the day, so the next read tries again.
        const why = String(e?.message ?? e).slice(0, 300);
        console.error("[marketPosition] competitor edge failed:", why);
        edgeError = why;
        value.findings.push({
          key: "market:competitor-edge-error",
          finding: `Why the better-rated businesses near you are ahead was not read: ${why}`,
          soWhat: "Nothing is concluded about them until this read works.",
          severity: "opportunity",
          weight: 86,
        });
        value.findings.sort((a, b) => b.weight - a.weight);
      }
    }

    // The league table's headline, as a finding in its own right. "London City Smiles
    // leads with 1,405 reviews to your 1,105" is the most concrete competitive fact we
    // have, and burying it inside a table the chat never reads would waste it.
    if (value.table && value.table.reviewGap > 0) {
      value.findings.push({
        key: "market:review-gap-to-leader",
        finding: value.table.takeaway,
        soWhat: "Review volume is what decides who appears in the map pack, and it's the gap you can actually close.",
        severity: "opportunity",
        weight: 84,
      });
    }
    if (value.density && value.density.withinHalfMile >= 2) {
      value.findings.push({
        key: "market:dense-cluster",
        finding: value.density.summary,
        soWhat: "At this density people choose on what they can see, rating, photos and how easily they can book.",
        severity: "opportunity",
        weight: 62,
      });
    }
    value.findings.sort((a, b) => b.weight - a.weight);
  } catch (e: any) {
    console.error("[marketPosition] failed:", e?.message);
    value = null;
  }

  if (!edgeError) cache.set(biz.id, { at: Date.now(), value });
  return value;
}
