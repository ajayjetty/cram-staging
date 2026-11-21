// How good a match is this business, really?
//
// The first version ranked purely by distance, which is how a hair salon ended up as the
// top "partner" for a co-working space: it was 0.2 miles away, and nothing else counted.
// Proximity is necessary for a local partnership but nowhere near sufficient, a great
// partner 0.8 miles away beats a pointless one next door.
//
// So a fit score, from four things we can actually know:
//
//   1. **Category fit**, does this TYPE of business genuinely share an audience (partner
//      mode) or genuinely need what the owner sells (customer mode)? The model scores the
//      category; this is the dominant term, because a wrong category can't be rescued by
//      being close or well-reviewed.
//   2. **Proximity**, decays, rather than dominating. Under half a mile is essentially
//      "next door"; past a couple of miles a local cross-promotion stops making sense.
//   3. **Credibility**, rating weighted by how many reviews back it. A 5.0 from 3 people
//      is not evidence; 4.6 from 800 is. Partnering with a badly-reviewed business costs
//      the owner reputation, so this cuts both ways.
//   4. **Size match**, a two-chair salon and a 40-branch chain rarely make a deal work.
//      A national chain won't answer a local email; that's a wasted approach, not a lead.
//
// Deliberately NOT in here: whether we found an email. Contactability decides how you
// reach someone, not whether they're worth reaching.

export type FitMode = "partner" | "customer";

/**
 * Blend the model's self-reported category score with its RANKING of the categories.
 *
 * Asking gpt-4o-mini to score fit 1-10 produces 9s and 10s across the board, however
 * firmly the prompt says otherwise, it has no incentive to call its own suggestion weak.
 * Its ORDERING is far more honest, because putting something first is a comparative claim
 * it can't dodge. So position carries most of the weight and the self-score adjusts it.
 *
 * Effect: five categories all scored "9" still spread out instead of tying, and the
 * owner's first card is the model's actual first choice rather than whichever happened to
 * be nearest.
 */
export function categoryFitFromRank(selfScore: number, rankIndex: number, total: number): number {
  const byRank = total <= 1 ? 8 : 10 - (rankIndex / (total - 1)) * 6; // 10 → 4
  const self = Math.min(10, Math.max(0, Number(selfScore) || 5));
  return Math.round((byRank * 0.7 + self * 0.3) * 10) / 10;
}

export type FitInput = {
  /** 0–10 from the model: how well this CATEGORY fits, before we know the business. */
  categoryFit: number;
  distanceMiles: number | null;
  /** Google rating as a string, e.g. "4.6", "" when unrated. */
  rating: string | number | null;
  reviewCount: number;
  mode: FitMode;
};

export type FitResult = {
  /** 0–100, higher is better. */
  score: number;
  /** Short human reason for the top-line ordering, or "" when nothing stands out. */
  reason: string;
};

/**
 * Distance → 0..1. Flat and near-full inside half a mile (all "just round the corner"),
 * then falling away, reaching ~0 by 5 miles.
 *
 * Unknown distance scores mid, not zero: we shouldn't bury a business just because
 * geocoding failed, nor promote it over one we know is close.
 */
export function proximityScore(distanceMiles: number | null): number {
  if (distanceMiles == null) return 0.5;
  const d = Math.max(0, distanceMiles);
  if (d <= 0.5) return 1;
  if (d >= 5) return 0.02;
  // Smooth decay between 0.5 and 5 miles.
  return Math.max(0.02, 1 - (d - 0.5) / 4.5);
}

/**
 * Rating + volume → 0..1. Volume matters because a rating with no reviews behind it is
 * noise; it saturates around 200 reviews, past which more doesn't tell us anything new.
 */
export function credibilityScore(rating: string | number | null, reviewCount: number): number {
  const r = typeof rating === "number" ? rating : parseFloat(String(rating ?? ""));
  const n = Math.max(0, reviewCount || 0);
  if (!Number.isFinite(r) || r <= 0) return 0.4; // unrated, neutral, not punished
  // 3.0 and below is a liability to be associated with; 5.0 is the ceiling.
  const quality = Math.min(1, Math.max(0, (r - 3) / 2));
  const confidence = Math.min(1, Math.log10(n + 1) / Math.log10(201)); // ~1 at 200 reviews
  // A great rating nobody has verified still counts for something, hence the floor.
  return Math.min(1, quality * (0.45 + 0.55 * confidence));
}

/**
 * Penalise businesses far outside the owner's own weight class.
 *
 * Review count is our only proxy for size, and it's a decent one locally: a corner shop
 * doesn't have 4,000 reviews. A national chain won't do a two-shop cross-promotion and
 * usually won't answer at all, so ranking one first wastes the owner's best slot.
 */
export function sizeMatchScore(reviewCount: number, mode: FitMode): number {
  const n = Math.max(0, reviewCount || 0);
  if (mode === "customer") {
    // Selling TO them: a bigger organisation is a bigger contract, not a problem. Only
    // the truly tiny (a one-person outfit with no footprint) is a weaker prospect.
    return n < 5 ? 0.6 : 1;
  }
  // Partnering WITH them: comparable scale is what makes a deal actually get agreed.
  if (n > 3000) return 0.35; // a chain — realistically won't do a local deal
  if (n > 1200) return 0.7;
  if (n < 5) return 0.65;    // no footprint to cross-promote into
  return 1;
}

/** Weights per goal. Category fit dominates in both, but the rest differ. */
const WEIGHTS: Record<FitMode, { fit: number; prox: number; cred: number; size: number }> = {
  // Local cross-promotion: being nearby genuinely matters, customers walk between them.
  partner: { fit: 0.5, prox: 0.22, cred: 0.18, size: 0.1 },
  // A B2B buyer 3 miles away is just as good a customer as one next door, so proximity
  // counts for much less and whether they're a serious operation counts for more.
  customer: { fit: 0.62, prox: 0.1, cred: 0.18, size: 0.1 },
};

export function scorePartnerFit(input: FitInput): FitResult {
  const w = WEIGHTS[input.mode];
  const fit = Math.min(1, Math.max(0, (Number(input.categoryFit) || 0) / 10));
  const prox = proximityScore(input.distanceMiles);
  const cred = credibilityScore(input.rating, input.reviewCount);
  const size = sizeMatchScore(input.reviewCount, input.mode);

  const score = Math.round((w.fit * fit + w.prox * prox + w.cred * cred + w.size * size) * 100);

  // Say WHY it ranked where it did, one reason, the one that actually moved it.
  // Caveats first. A chain with 9,000 reviews scores high on credibility, so praising it
  // as "well established" while omitting that it won't do a local deal is the least
  // useful true thing we could say. Warn, then praise.
  let reason = "";
  if (size < 0.5) reason = "Large chain, may not do a local deal";
  else if (fit <= 0.3) reason = "Weaker match, worth a look, not a priority";
  else if (fit >= 0.8) reason = input.mode === "customer" ? "Strong fit for what you sell" : "Strong audience overlap";
  else if (input.distanceMiles != null && input.distanceMiles <= 0.3) reason = "Right on your doorstep";
  else if (cred >= 0.75) reason = "Well established locally";

  return { score, reason };
}
