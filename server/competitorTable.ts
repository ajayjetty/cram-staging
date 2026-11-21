// The local league table, and where the owner sits in it.
//
// The benchmark we had said "you're 0.3★ behind the practices near you". True, but an
// owner cannot act on a median, they act on a name. What they actually want is the thing
// a good analyst would hand them:
//
//   London City Smiles       ~1,405   4.8   🔴 Apex threat
//   Dental Beauty Islington  ~1,105   4.6   🟢 Strong second
//   Angel Smile Dental         ~233   4.7   🟡 Quality, low volume
//
//   The gap: ~300 reviews behind the leader.
//
// Every column here comes from data we ALREADY pull for the benchmark, name, rating and
// review count are in the Text Search response. Nothing new is fetched; the numbers were
// simply being reduced to a median and thrown away.
//
// ⚠️ These are public claims about named businesses, so the labels describe MEASUREMENTS
// ("dominates on volume and rating"), never judgements ("badly run"). Volume and rating
// are facts; anything beyond them would be us editorialising about someone's livelihood.

export type TableCompetitor = {
  name: string;
  rating: number | null;
  reviewCount: number;
  /** Distance from the owner, when we know it. */
  distanceMiles?: number | null;
};

export type ThreatLevel = "apex" | "strong" | "quality" | "low" | "self";

export type TableRow = {
  name: string;
  rating: number | null;
  reviewCount: number;
  isSelf: boolean;
  threat: ThreatLevel;
  /** Plain-English reason for the label, shown, so the ranking is never a black box. */
  threatWhy: string;
  distanceMiles?: number | null;
};

export type CompetitorTable = {
  rows: TableRow[];
  /** Where the owner ranks by review volume, 1-based. */
  selfRank: number;
  /**
   * How many businesses were RANKED, the owner plus every rival, before `rows` is
   * truncated for display.
   *
   * `rows.length` is not this number and must never be used as it. The dashboard's
   * standing card did exactly that and rendered "You're 7th of 6 nearby", which is not a
   * ranking, it is a typo with a number in it. An owner who reads that stops believing the
   * rest of the card, and the rest of the card is true.
   */
  total: number;
  /** The business with the most reviews (may be the owner). */
  leaderName: string;
  /** Reviews behind the leader; 0 when they ARE the leader. */
  reviewGap: number;
  /** One line stating the position, ready to show. */
  takeaway: string;
};

/** Below this a "market leader" claim is meaningless, a two-shop street isn't a market. */
const MIN_ROWS = 3;

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Rank the local market by review volume, the metric that actually drives the map pack -
 * with rating as the tiebreak.
 *
 * Returns null when there isn't enough of a market to rank, rather than presenting a
 * two-row table as a competitive landscape.
 */
export function buildCompetitorTable(
  self: TableCompetitor,
  competitors: TableCompetitor[],
  /** Every business by default; a caller may ask for fewer, and the owner is then kept in. */
  maxRows?: number,
): CompetitorTable | null {
  const rivals = competitors.filter(
    // resolver-ok: a business on Google Places against his own business's name, not a record of his
    (c) => c.name.trim().toLowerCase() !== self.name.trim().toLowerCase() && c.rating != null && c.rating > 0,
  );
  if (rivals.length + 1 < MIN_ROWS) return null;

  // Rule 4: a rating not on file is never read as 0; in the tiebreak it sorts after every known rating.
  const all = [{ ...self, isSelf: true }, ...rivals.map((r) => ({ ...r, isSelf: false }))].sort(
    (a, b) => b.reviewCount - a.reviewCount || (a.rating == null ? (b.rating == null ? 0 : 1) : b.rating == null ? -1 : b.rating - a.rating),
  );

  const leader = all[0];
  const topRating = Math.max(...all.map((c) => c.rating).filter((v): v is number => v != null));
  const selfIdx = all.findIndex((c) => c.isSelf);
  const selfRank = selfIdx + 1;
  const reviewGap = Math.max(0, leader.reviewCount - self.reviewCount);

  // ⚠️ The owner is ALWAYS in their own standing table.
  //
  // This was a plain `all.slice(0, maxRows)`. Sound Urrow ranked 7th of 8, `maxRows` is 6,
  // so the owner's row fell off the end: a card headed "See where you stand nearby" listing
  // six businesses, none of them theirs. The further behind you are, exactly when you most
  // need to see it, the more certain you were to be cut.
  //
  // So: take the top rivals, then put the owner back if the slice dropped them.
  const visible = maxRows ? all.slice(0, maxRows) : [...all];
  if (!visible.some((c) => c.isSelf)) {
    const me = all[selfIdx];
    if (me) visible[visible.length - 1] = me;   // trade the weakest shown rival for yourself
  }

  const rows: TableRow[] = visible.map((c) => {
    const rating = c.rating;
    const isLeader = c === leader;
    // Volume relative to the leader is what decides visibility; rating decides the click.
    const share = leader.reviewCount ? c.reviewCount / leader.reviewCount : 0;

    let threat: ThreatLevel;
    let threatWhy: string;
    if (isLeader && !c.isSelf) {
      threat = "apex";
      threatWhy = "Most reviews in the area, and rated at or near the top";
    } else if (share >= 0.5) {
      threat = "strong";
      threatWhy = "Within reach of the leader on volume";
    } else if (rating != null && rating >= topRating - 0.1 && c.reviewCount > 0) {
      threat = "quality";
      threatWhy = "Rated as well as anyone, but far fewer reviews";
    } else {
      threat = "low";
      threatWhy = "Neither volume nor rating puts them in the running";
    }
    if (c.isSelf) threat = "self";

    return {
      name: c.name,
      rating: c.rating,
      reviewCount: c.reviewCount,
      isSelf: !!c.isSelf,
      threat,
      threatWhy,
      distanceMiles: c.distanceMiles ?? null,
    };
  });

  // The single sentence an owner would repeat to someone else.
  const selfIsLeader = leader.isSelf === true;
  const takeaway = selfIsLeader
    ? `You lead the area on review volume with ${self.reviewCount}, ahead of ${all[1]?.name ?? "the rest"}.`
    : `${leader.name} leads on volume with ${leader.reviewCount} reviews to your ${self.reviewCount}. You're ${ordinal(selfRank)} of ${all.length}, about ${reviewGap} behind.` +
      (self.rating != null && self.rating > 0 && leader.rating != null && leader.rating > self.rating
        ? ` They also hold ${round1(leader.rating)}★ against your ${round1(self.rating)}★.`
        : "");

  return { rows, selfRank, total: all.length, leaderName: leader.name, reviewGap, takeaway };
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

// ── Density and clustering ──────────────────────────────────────────────────

export type Located = { name: string; lat: number | null; lng: number | null; distanceMiles?: number | null };

export type DensityPicture = {
  /** How many rivals sit within a short walk. */
  withinHalfMile: number;
  withinMile: number;
  /** Every one with a distance, nearest first, with the direction they lie in. */
  closest: Array<{ name: string; distanceMiles: number; bearing: string }>;
  /** One line describing the pressure they're under. */
  summary: string;
};

/**
 * Who is physically closest, and in which direction.
 *
 * "You're sandwiched between X to the north and Y to the south" is the sentence that makes
 * a competitive map click, and it needs nothing but coordinates we already have.
 */
export function describeDensity(
  self: { lat: number | null; lng: number | null; name: string },
  competitors: Located[],
  peerLabel = "competitors",
): DensityPicture | null {
  if (self.lat == null || self.lng == null) return null;

  const withDistance = competitors
    // resolver-ok: a business on Google Places against his own business's name, not a record of his
    .filter((c) => c.lat != null && c.lng != null && c.name.trim().toLowerCase() !== self.name.trim().toLowerCase())
    .map((c) => ({
      name: c.name,
      distanceMiles: c.distanceMiles ?? haversineMiles(self.lat!, self.lng!, c.lat!, c.lng!),
      bearing: compassBearing(self.lat!, self.lng!, c.lat!, c.lng!),
    }))
    .filter((c) => Number.isFinite(c.distanceMiles))
    .sort((a, b) => a.distanceMiles - b.distanceMiles);

  if (!withDistance.length) return null;

  const withinHalfMile = withDistance.filter((c) => c.distanceMiles <= 0.5).length;
  const withinMile = withDistance.filter((c) => c.distanceMiles <= 1).length;
  // ⚠️ Round to 0.1 and anything under 264 feet becomes "0 mi", which reads as a bug
  // rather than as "next door", The Hub RWC at 0.04 mi displayed as "0 mi west".
  // Keep two decimals below a tenth of a mile so a genuinely adjacent business looks
  // adjacent instead of looking like missing data.
  const round = (mi: number) => (mi < 0.1 ? Math.round(mi * 100) / 100 : Math.round(mi * 10) / 10);
  const closest = withDistance.map((c) => ({ ...c, distanceMiles: round(c.distanceMiles) }));

  // Two rivals on opposite sides is a materially different situation from two on the same
  // side, it's the difference between competing for a street and being surrounded.
  const [a, b] = closest;
  const pincered = b && oppositeish(a.bearing, b.bearing) && b.distanceMiles <= 0.5;

  const summary = pincered
    ? `You're between ${a.name} (${a.distanceMiles} mi ${a.bearing}) and ${b.name} (${b.distanceMiles} mi ${b.bearing}): ${withinHalfMile} ${peerLabel} inside half a mile.`
    : withinHalfMile > 0
      ? `${withinHalfMile} ${peerLabel} within half a mile, the nearest being ${a.name} at ${a.distanceMiles} mi ${a.bearing}.`
      : `Nothing within half a mile, the nearest is ${a.name}, ${a.distanceMiles} mi ${a.bearing}.`;

  return { withinHalfMile, withinMile, closest, summary };
}

const EARTH_MILES = 3958.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversineMiles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Compass direction from a → b, as a word an owner would use. */
export function compassBearing(aLat: number, aLng: number, bLat: number, bLng: number): string {
  const y = Math.sin(rad(bLng - aLng)) * Math.cos(rad(bLat));
  const x =
    Math.cos(rad(aLat)) * Math.sin(rad(bLat)) -
    Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLng - aLng));
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return dirs[Math.round(((deg + 360) % 360) / 45) % 8];
}

/** Roughly opposite directions, 3+ compass points apart on an 8-point rose. */
function oppositeish(a: string, b: string): boolean {
  const dirs = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  const ia = dirs.indexOf(a);
  const ib = dirs.indexOf(b);
  if (ia < 0 || ib < 0) return false;
  const gap = Math.abs(ia - ib);
  return Math.min(gap, 8 - gap) >= 3;
}
