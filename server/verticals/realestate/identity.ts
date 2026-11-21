/**
 * THE IDENTITY RULES, WRITTEN DOWN ONCE (RC1, the owner 10-23): what makes two records of a kind the same one. Every write path of
 * the kind finds or makes its record by its rule, and no path matches records another way.
 *  - A BUILDING is its street address, normalized, and its town (propertyKey below): the building store's own key (properties
 *    .addressKey, entities/property.ts), the upload's (uploadV2/save.ts) and a deal's (dealOps.ts buildingFor).
 *  - A SUITE is its building (the same key as its building's), its suite label, its floor and its lease type (suiteIdentity below; the
 *    owner 10-23: a direct lease and a sublease of one suite are two listings); its size, basis and rent are values on it, each report
 *    a reading of it. A space with no suite label is its building only; which of a building's
 *    unlabeled spaces a row is, the save decides from what is on file and flags when it cannot tell (listingsTable.ts matcherOf, L67).
 *  - A CONTACT is its email, else its number, else its whole name with its company: personMatch.ts matchPerson (with contacts.ts
 *    holderOf); one of that name whose email, number or company on file is another is a question, never the same contact.
 *  - A DEAL is his client, its space (the listing by its id, else its building and suite) and its kind: dealIdentity.ts sameDealOf.
 *  - A TENANCY is its suite (its building and unit), its tenant (their contact by id) and its lease start: tenancyIdentity.ts.
 *  - A LEAD is its person and its company, each by its contact's id: leadIdentity.ts.
 *  - A CLIENT BRIEF (their search) is its client, by id: one current, earlier ones kept (briefIdentity.ts); its shortlist is one current
 *    ranking, earlier ones kept as replaced (rankingKept.ts, 0125).
 *  - A CLOSING is its deal: one open closing per deal (closingIdentity.ts); a step's person is their contact, by id.
 *  - A FOLLOW-UP is its deal and its client's contact: one running per deal and client (followUpRules.ts planForDeal).
 *  - A REPAIR is its building, unit and trade while open: a second is asked about, his "another" logs it (repairOps.ts log).
 *  - A ROUND is a version of its deal (dealTerms, one per deal and version): the newer overtakes the one before, marked superseded; an
 *    offer's basis not said comes from the listing it is on (the market listing, or his own listing's asking), said (dealOps.ts newRound).
 *  - A TASK OR REMINDER is its owner, its subject records and its due time; only an exact repeat is a duplicate (server/taskIdentity.ts).
 *  - A BOOKING is who it is with (by id), its minute, what it is for and its deal; only an exact repeat is a duplicate (server/appointmentIdentity.ts).
 *  - A DOCUMENT is a version: a new one supersedes the one before (supersededById); a DRAFT, a page or a post the same (previousDraftId; a
 *    repeat in one turn is its new version, L60); a post made from a draft keeps it by id (socialPosts.draftId), and what it is about
 *    is that draft's links. A document's own rows are snapshots of it as made, on their createdAt.
 *  - A MANAGED PROPERTY is its building (the building rule above), managed a flag on it: there is no second record.
 * Pure: no database here.
 */

/**
 * The kinds of street a building's key drops. The same words as before, written apart from the other noise
 * (the desk, 10-10) so "a different kind of street" can be told from "the" and "suite" (addressDisagrees.ts).
 */
export const STREET_KINDS: ReadonlySet<string> = new Set([
  "street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "drive", "dr",
  "lane", "ln", "court", "ct", "place", "pl", "way", "highway", "hwy",
]);
/** Noise that makes one building look like three rows. */
const ADDR_NOISE = new Set([...Array.from(STREET_KINDS), "suite", "ste", "unit", "the", "of", "and"]);

const DIRECTIONS: Record<string, string> = {
  n: "north", s: "south", e: "east", w: "west",
  ne: "northeast", nw: "northwest", se: "southeast", sw: "southwest",
};

/**
 * The STREET part of an address, normalised.
 *
 * "2900 Bay Road, Redwood City, CA" and "2900 Bay Rd." are the same building. Without
 * this a realtor ends up with the same property three times and the history splits
 * across them, which is the failure that makes people abandon a CRM.
 *
 * Everything after the first comma is dropped, because a realtor writes the city
 * sometimes and not others, and a key that includes it would miss the short form. The
 * suite is dropped too: a suite is a unit inside a property, not a property.
 */
export function addressKeyOf(address: string): string {
  const street = (address ?? "").split(",")[0];
  const stripped = street.toLowerCase()
    // A suite written with a letter only ("Suite A", "Unit B") is a suite too (Bug 253): it kept
    // "suite a" in the key, so the building had two rows and a signing on one froze nothing on the other.
    // parse-only: address normalised for the property dedupe key (the suite is a unit, not a building)
    .replace(/(?:\b(?:suite|ste|unit|apt)\b\.?|#)\s*(?:[a-z]?\d+[a-z]?|[a-z])\b/g, " ")
    // parse-only: address normalised for the property dedupe key
    .replace(/[^a-z0-9\s]/g, " ");
  const words = stripped.split(/\s+/).filter(Boolean)
    .map((w) => DIRECTIONS[w] ?? w)
    .filter((w) => !ADDR_NOISE.has(w));
  return words.join(" ").trim();
}

/**
 * The key a property is actually deduplicated on.
 *
 * The street alone is not enough: 100 Main Street exists in every town in America, and
 * collapsing two of them into one building would be worse than having duplicates. So the
 * city joins the key when we know it, and an address with no city simply keys on the
 * street, which is the honest answer to "we were not told which city".
 */
export function propertyKey(address: string, city?: string | null): string {
  const street = addressKeyOf(address);
  if (!street) return "";
  // parse-only: town normalised for the property dedupe key
  const town = (city ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean).join(" ");
  return town ? `${street}|${town}` : street;
}

/** The street part of a building's key (propertyKey before its town); the database makes the same (properties.streetKey, 0196). Pure. */
export const streetKeyOf = (buildingKey: string): string => buildingKey.split("|")[0];

/**
 * WHETHER A SPACE MAY BE ON A BUILDING (build-1031 Rule 1C: a fact on a space comes only from its own building): the building's
 * street key is the street key of the space's own address. A report that prints one listing number for spaces at several
 * addresses (a park) names one building for all of them; each space is still only on the building at its own address. Pure.
 */
export const isOwnBuilding = (spaceAddress: string, buildingKey: string, zips?: { space: unknown; building: unknown }): boolean => {
  const own = addressKeyOf(spaceAddress);
  if (own === "" || own !== streetKeyOf(buildingKey)) return false;
  // THE SAME STREET IN ANOTHER ZIP IS ANOTHER BUILDING (build-1031, the copy of 36: 1601 El Paseo Real in 94063 was on the one in
  // 94002, neither naming its town, so their keys were the street alone): both ZIPs stated and different is never its own building.
  const five = (z: unknown) => (z == null ? "" : String(z).trim().slice(0, 5));
  return !(zips && five(zips.space) && five(zips.building) && five(zips.space) !== five(zips.building));
};

/** What sets a suite's part of its identity after its building's. */
export const SPACE_MARK = "#";

/** A key's spelling of one part (a suite label, a floor): lower case, its letters, digits and dots. Pure. */
export const keyBit = (v: unknown): string => (v == null ? "" : String(v).toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim()); // parse-only: a key's spelling

/**
 * A SUITE'S IDENTITY: its building (propertyKey of its address and town, the building's own key) and, when it has its own label, its
 * suite, floor and lease type (the owner 10-23: Direct and Sublease of one suite stay two listings, new and old records alike; the
 * lease type as the file writes it, listings.leaseType). A space with no suite label is its building only (L67). Pure.
 */
export function suiteIdentity(f: { address?: unknown; town?: unknown; space?: unknown; floor?: unknown; leaseType?: unknown }): string {
  const space = keyBit(f.space) !== "" ? [f.space, f.floor, f.leaseType].map(keyBit).join("|") : "";
  return `${propertyKey(String(f.address ?? ""), f.town == null ? null : String(f.town))}${SPACE_MARK}${space}`.slice(0, 300);
}
