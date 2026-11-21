/**
 * The schema.org JSON-LD for a business, written out ready to paste.
 *
 * WHY THIS EXISTS
 *
 * The GEO report told owners to "add schema.org structured data (Organization/LocalBusiness
 * + your industry type)". Every word of that is correct and almost none of it is usable: a
 * dentist does not know what JSON-LD is, and the advice ends with them forwarding a sentence
 * to a web developer who bills them for twenty minutes.
 *
 * We already hold everything the markup needs, name, address, phone, hours, website,
 * category, rating, review count. So the honest version of that advice is not advice at all;
 * it is the finished block, correct for THIS business, that they paste once.
 *
 * NOTHING HERE IS INVENTED. Every field is omitted unless we hold a real value for it.
 * Structured data is a machine-readable claim about a business, a guessed phone number or
 * an assumed opening time would be published as fact, and could send someone to a closed
 * door. Empty is always better than plausible.
 */

import type { Business } from "../drizzle/schema";

/**
 * The rating our hosted pages may claim, from the reviews we actually hold.
 *
 * Google's review-snippet rules: `AggregateRating` needs genuine reviews and a count, and
 * an engine cites a structured rating far more readily than one buried in prose. So: the
 * average and count of the reviews on file, rounded to one decimal, and NOTHING when there
 * are none, a rating of 0 from 0 reviews is a claim, silence is the truth.
 */
export function aggregateRatingFor(reviews: Array<{ rating: number | null }>): { ratingValue: number; reviewCount: number } | null {
  const rs = reviews.map((r) => Number(r.rating)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
  if (!rs.length) return null;
  return { ratingValue: Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 10) / 10, reviewCount: rs.length };
}

/** The schema.org type for an industry, LocalBusiness when we have no better one. */
export function schemaTypeFor(industry: string | null | undefined): string {
  return SCHEMA_TYPE[String(industry ?? "").toLowerCase()] ?? "LocalBusiness";
}

const SCHEMA_TYPE: Record<string, string> = {
  dental: "Dentist",
  medical: "MedicalBusiness",
  legal: "LegalService",
  realestate: "RealEstateAgent",
  restaurant: "Restaurant",
  retail: "Store",
  fitness: "ExerciseGym",
  beauty: "BeautySalon",
  automotive: "AutoRepair",
  homeservices: "HomeAndConstructionBusiness",
  education: "EducationalOrganization",
  hospitality: "LodgingBusiness",
};

/** Full day names, because schema.org rejects abbreviations. */
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Turn one Google-style hours line into a schema.org opening-hours entry.
 *
 * Returns null on anything it doesn't fully understand, a half-parsed opening time is a
 * published falsehood about when a real business is open.
 */
export function parseHoursLine(line: string): { day: string; opens: string; closes: string } | null {
  const raw = (line || "").trim();
  // parse-only: day name at the start of an hours line (data format)
  const day = DAYS.find((d) => raw.toLowerCase().startsWith(d.toLowerCase()));
  if (!day) return null;
  // A closed day carries no time range, so the time format below finds none (no word is read).

  // "Monday: 10:00 AM – 11:00 PM", en-dash, em-dash or hyphen, 12- or 24-hour.
  // parse-only: an opening-hours line format (time range)
  const m = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[–—-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;

  const to24 = (h: string, min: string | undefined, mer: string | undefined): string | null => {
    let hour = parseInt(h, 10);
    if (Number.isNaN(hour) || hour > 24) return null;
    const suffix = (mer || "").toLowerCase();
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:${min ?? "00"}`;
  };

  const opens = to24(m[1], m[2], m[3]);
  const closes = to24(m[4], m[5], m[6]);
  if (!opens || !closes) return null;
  return { day, opens, closes };
}

/**
 * Stock-photo hosts, which must never be published as a business's own premises.
 *
 * Seeded and demo accounts carry Unsplash URLs in `googlePhotoUrl`, and a real one can too
 * if an owner pasted a placeholder during onboarding. Structured data is read by machines as
 * fact, so "here is a photo of us" pointing at a stock library is a misrepresentation we'd
 * be publishing on their behalf.
 */
const STOCK_PHOTO_HOSTS = ["images.unsplash.com", "unsplash.com", "images.pexels.com", "pexels.com", "placehold.co", "placeholder.com", "via.placeholder.com", "picsum.photos"];

export function isStockPhoto(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    // parse-only: host name
    return STOCK_PHOTO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    // Not an absolute URL. That includes our OWN photo proxy ("/api/place-photo?…"), which
    // is relative, and a relative URL inside JSON-LD resolves against the page it sits on,
    // which here is the owner's own domain. It would point at a path their site doesn't
    // serve. Unusable is not publishable, so it's excluded along with anything unparseable.
    return true;
  }
}

/**
 * Cut to a length without severing a word.
 *
 * The first version ended a published description mid-word, "...the person with a good job
 * an", which reads as a broken product rather than a considered summary.
 */
export function truncateAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  // Prefer a sentence end, then a word boundary, before falling back to a hard cut.
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence > max * 0.6) return cut.slice(0, sentence + 1).trim();
  const space = cut.lastIndexOf(" ");
  return `${(space > 0 ? cut.slice(0, space) : cut).trim()}…`;
}

export type SchemaResult = {
  /** The JSON-LD block, pretty-printed and ready to paste. */
  code: string;
  /** Fields we could fill from real data, shown so the owner can see what it covers. */
  included: string[];
  /** Fields we deliberately left out, and why. Honest about what's missing. */
  missing: string[];
};

export function buildSchemaMarkup(biz: Business): SchemaResult {
  const type = SCHEMA_TYPE[String(biz.industry ?? "").toLowerCase()] ?? "LocalBusiness";
  const included: string[] = [];
  const missing: string[] = [];

  const node: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": type,
    name: biz.name,
  };
  included.push("business name", `type (${type})`);

  if (biz.website) {
    node.url = biz.website;
    included.push("website");
  } else {
    missing.push("website, add it in Settings and regenerate");
  }

  if (biz.phone) {
    node.telephone = biz.phone;
    included.push("phone");
  } else {
    missing.push("phone, not on your profile");
  }

  if (biz.email) node.email = biz.email;

  // The address as written on the profile: schema.org's address takes Text, and the line is not
  // split into region and postcode by its layout (10-05, no hardcoding).
  const address = String(biz.address ?? "").trim();
  if (address) {
    node.address = address;
    included.push("postal address");
  } else {
    missing.push("address, not on your profile");
  }

  const hours = biz.openingHours;
  const spec = hours.map(parseHoursLine).filter((h): h is NonNullable<typeof h> => !!h);
  if (spec.length) {
    node.openingHoursSpecification = spec.map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${h.day}`,
      opens: h.opens,
      closes: h.closes,
    }));
    included.push(`opening hours (${spec.length} day${spec.length === 1 ? "" : "s"})`);
  } else {
    missing.push("opening hours, none on file we could read");
  }

  // Ratings are the field most likely to be wrong later. Google's own rating changes as
  // reviews arrive, and stale aggregateRating in a page's source is a known penalty, so it
  // only goes in when there is a real, non-trivial number behind it.
  const rating = parseFloat(String(biz.googleRating ?? ""));
  const reviews = biz.googleReviewCount; // Rule 4: a count not on file is not 0; no rating node goes in without it
  if (!Number.isNaN(rating) && rating > 0 && reviews != null && reviews > 0) {
    node.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: String(rating),
      reviewCount: String(reviews),
    };
    included.push(`rating (${rating} from ${reviews} reviews)`);
  }

  // Only a photo OF THIS BUSINESS. A seeded or placeholder image published as `image` on a
  // LocalBusiness node is a machine-readable claim that a stock photo is their premises -
  // caught in review when this emitted an Unsplash URL for a real studio.
  if (biz.googlePhotoUrl && !isStockPhoto(biz.googlePhotoUrl)) {
    node.image = biz.googlePhotoUrl;
    included.push("photo");
  } else if (biz.googlePhotoUrl) {
    missing.push("photo, the one on file can't be published here (it's a stock image, or a link only our app can serve)");
  }

  if (biz.knowledgeBase) {
    // parse-only: an opening-hours line format (time range)
    const whole = String(biz.knowledgeBase).replace(/\s+/g, " ").trim();
    const shown = truncateAtWord(whole, 500);
    node.description = shown;
    // The 500 is the search engines' display length; when it is reached he is told, never cut quietly.
    included.push(shown.length < whole.length ? "description (the first 500 characters of your notes, the length search engines show)" : "description");
  }

  const code = `<script type="application/ld+json">\n${JSON.stringify(node, null, 2)}\n</script>`;
  return { code, included, missing };
}
