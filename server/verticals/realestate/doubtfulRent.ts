/**
 * A RENT FAR BELOW THE REST, ONE RULE EVERYWHERE (break 44, the test lane 10-05: the market snapshot
 * averaged a $0.35 row the ranking itself called doubtful, and its San Bruno figure disagreed with
 * query_records' on the same listings). A rent per SF per month under three tenths of the middle of
 * the rents beside it is probably a yearly figure or a typo. The ranking (scoreWork doubtfulRents),
 * query_records' doubtful-rent mark and the snapshot's averages all read it from here.
 *
 * Needs five priced listings to know what the middle is. Pure.
 */
export const DOUBTFUL_SHARE = 0.3;

/** The middle of the stated rents (each above zero), or null with fewer than five. */
export function rentMiddle(rents: Array<number | null | undefined>): number | null {
  const xs = rents.filter((r): r is number => typeof r === "number" && Number.isFinite(r) && r > 0).sort((a, b) => a - b);
  return xs.length < 5 ? null : xs[Math.floor(xs.length / 2)];
}

/** Whether this rent is far below the middle of the rents beside it. */
export const isDoubtfulRent = (rent: number | null | undefined, middle: number | null): boolean =>
  middle != null && typeof rent === "number" && rent > 0 && rent < middle * DOUBTFUL_SHARE;
