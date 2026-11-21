// The three numbers under the verdict.
//
// The planning mockup shows the answer resting on real figures, "4.9★ your rating / 4.6
// nearby", "55 your reviews / Fox Theatre has 510", "6th of 8 on review volume". This
// builds them from the market position the turn ALREADY computed, so a tile costs nothing
// extra: no Places call, no probe, no billing. If the turn did not measure the market,
// there are no tiles, and the card renders without them.
//
// ⚠️ A tile is a claim in the largest type on the card. Three rules hold it honest:
//
//   1. **Nothing is inferred.** Every figure is copied from the competitor table or the
//      business's own listing. Nothing is averaged into existence or rounded into a
//      better story.
//   2. **No rank without a real sample.** `analyseMarketPosition` already refuses to rank
//      a two-shop street; if it declined, so do we. A rank out of 2 is a boast.
//   3. **A missing number is a missing tile**, never a zero or a dash. "0 reviews" reads
//      as a measurement; silence reads as what it is.

export type ReplyTile = {
  /** The number itself, what the eye lands on. */
  value: string;
  /** What it is. */
  label: string;
  /** The comparison that gives it meaning. */
  sub?: string;
  /** `good` = you are winning this one, `gap` = this is the one to close. */
  tone?: "good" | "gap" | "plain";
};

type Row = { name: string; rating?: number | null; reviewCount?: number | null };

const ordinal = (x: number): string => {
  const s = ["th", "st", "nd", "rd"];
  const v = x % 100;
  return x + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
};

/**
 * Build the proof tiles from an already-computed market position.
 *
 * ⚠️ The table contains COMPETITORS ONLY. The owner's own position is in `selfRank`,
 * `reviewGap` and `leaderName`, there is no row to read it off, and the first version of
 * this function looked for one, found nothing, and rendered no tiles at all while every
 * test passed against a fixture that had one.
 *
 * `selfRating` comes from the caller because the market analysis does not carry it.
 */
export function tilesFromMarket(market: unknown, selfRating?: number | null): ReplyTile[] {
  const m = market as {
    peerMedianRating?: number | null;
    ratingRank?: number | null;
    sampleSize?: number | null;
    table?: { rows?: Row[]; selfRank?: number; leaderName?: string; reviewGap?: number } | null;
  } | null | undefined;
  if (!m?.table) return [];

  const rows: Row[] = Array.isArray(m.table.rows) ? m.table.rows : [];
  const leader = rows.filter((r) => r.reviewCount != null).sort((a, b) => (b.reviewCount as number) - (a.reviewCount as number))[0]; // Rule 4: unknown counts are filtered out above
  const gap = m.table.reviewGap;
  // Their own review count is the leader's minus the stated gap, the two numbers the
  // analysis DOES carry. Derived, not guessed, and it matches the sentence in `takeaway`.
  const selfReviews = leader?.reviewCount != null && typeof gap === "number" ? leader.reviewCount - gap : null;
  const tiles: ReplyTile[] = [];

  if (selfRating != null && m.peerMedianRating != null) {
    tiles.push({
      value: `${selfRating}★`,
      label: "your rating",
      sub: `${m.peerMedianRating} nearby`,
      tone: selfRating > m.peerMedianRating ? "good" : "plain",
    });
  }

  if (selfReviews != null && leader) {
    tiles.push({
      value: String(selfReviews),
      label: "your reviews",
      sub: `${leader.name} has ${leader.reviewCount}`,
      tone: (gap ?? 0) > 0 ? "gap" : "good",
    });
  }

  // "7th of 8", the total is the peer sample plus the owner. Only when the analysis
  // considered the sample big enough to rank at all; it refuses on a two-shop street.
  if (m.table.selfRank && m.sampleSize && m.sampleSize >= 3) {
    const total = m.sampleSize + 1;
    tiles.push({
      value: `${ordinal(m.table.selfRank)} of ${total}`,
      label: "on review volume",
      sub: m.ratingRank != null ? `${ordinal(m.ratingRank)} on rating` : undefined,
      tone: m.table.selfRank > Math.ceil(total / 2) ? "gap" : "good",
    });
  }

  return tiles;
}
