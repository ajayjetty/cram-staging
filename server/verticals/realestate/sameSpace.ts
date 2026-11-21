/**
 * THE SAME SPACE IN TWO FILES THAT PRINT IT DIFFERENTLY, MATCHED BY CODE AFTER THE READ (the owner, 10-20): the read's call never
 * deals with his listings on file, and no model decides a match. Typed comparisons only, for each space of the file whose own
 * identity no listing on file has:
 *   1. the same address and ZIP and the same suite: the same space;
 *   2. the same address and ZIP, one side with no suite, and the same size and the same rent: the same space;
 *   3. the same address and ZIP, the same size stated on both, and no other part of either that differs where both state it
 *      (suite, floor, lease type, rent): a part one side leaves blank never differs (the owner's #70, 10-21: on a test account,
 *      551 Tailor Way Suite 1 was kept twice from one sheet, one listing with floor 1 and lease type Direct, one with both blank);
 *   anything else is kept as its own listing, and each such space with a listing of his at its address is listed in the read's result.
 * The write updates the listing matched by its id. Listings this file's own earlier reading wrote are left out: two spaces of one file
 * are two spaces. A space two listings match, or a listing two spaces match, is kept apart and listed. Pure.
 */
import { oldPathCalled } from "../../modules/file-reading/guard";
import { identityOf, keyBit } from "./listingRows";
import { SPACE_MARK } from "./listingsTable";

type Facts = Record<string, unknown>;
/** The building part of an identity (listingsTable.ts buildingKeyOf, kept here so the two files load in either order). */
const buildingOf = (f: Facts) => identityOf(f).split(SPACE_MARK)[0];
/** The address, ZIP and suite, compared as the identity spells them. */
const suiteOf = (f: Facts) => identityOf({ address: f.address, zip: f.zip, space: f.space });
const has = (v: unknown) => v != null && String(v).trim() !== "";
const num = (v: unknown) => (has(v) && Number.isFinite(Number(v)) ? Number(v) : null);
/** Both state it, and the two are equal. */
const same = (a: unknown, b: unknown) => num(a) != null && num(a) === num(b);
// Each end against the same end, both stated (Rule 4, BUILD-1031: an end not stated is never taken from the other end).
const sameSizeAndRent = (a: Facts, b: Facts) =>
  same(a.sfMin, b.sfMin) && same(a.sfMax, b.sfMax) && same(a.rentMonthMin, b.rentMonthMin) && same(a.rentMonthMax, b.rentMonthMax);
/** Neither states it, or both state it the same, as the identity spells a part (keyBit). */
const agrees = (a: unknown, b: unknown) => !has(a) || !has(b) || keyBit(a) === keyBit(b);
/** Rule 3: the same size stated on both, and nothing else stated on both that differs. */
export const noPartDiffers = (a: Facts, b: Facts): boolean =>
  same(a.sfMin, b.sfMin) && same(a.sfMax, b.sfMax)
  && (["space", "floor", "leaseType", "rentMonthMin", "rentMonthMax"] as const).every((k) => agrees(a[k], b[k]));
const named = (f: Facts) => `${String(f.address ?? "")}${has(f.space) ? `, ${String(f.space)}` : ", no suite"}`;

export function sameSpacesOnFile(rows: Array<{ fields: Facts }>, onFile: Array<{ id: number; propertyKey: string; fields: Facts }>, fileKeys: Set<string>):
  { listingIds: Array<number | null>; keptApart: string[] } {
  oldPathCalled("sameSpacesOnFile");
  const theirs = onFile.filter((l) => !fileKeys.has(l.propertyKey));
  const ids = new Set(theirs.map((l) => identityOf(l.fields)));
  const listingIds: Array<number | null> = rows.map(() => null);
  const keptApart: string[] = [];
  const matchedBy = new Map<number, number[]>();
  rows.forEach((r, row) => {
    if (ids.has(identityOf(r.fields))) return;
    const here = theirs.filter((l) => buildingOf(l.fields) === buildingOf(r.fields));
    if (!here.length) return;
    const match = here.filter((l) => (has(r.fields.space) && has(l.fields.space)
      ? suiteOf(l.fields) === suiteOf(r.fields)
      : (has(r.fields.space) !== has(l.fields.space) && sameSizeAndRent(r.fields, l.fields)) || noPartDiffers(r.fields, l.fields)));
    if (match.length === 1) { listingIds[row] = match[0].id; (matchedBy.get(match[0].id) ?? matchedBy.set(match[0].id, []).get(match[0].id)!).push(row); return; }
    keptApart.push(match.length
      ? `${named(r.fields)}: kept as its own listing, because ${match.length} of his listings at that address match it (${match.map((l) => `#${l.id}`).join(", ")})`
      : `${named(r.fields)}: kept as its own listing; his ${here.length === 1 ? "listing" : "listings"} at that address (${here.map((l) => `#${l.id} ${has(l.fields.space) ? String(l.fields.space) : "no suite"}`).join(", ")}) ${here.length === 1 ? "is" : "are"} not the same suite, nor the same size and rent, nor the same size with no other part that differs`);
  });
  // A listing two spaces of this file match is neither's: each kept apart.
  for (const [id, at] of Array.from(matchedBy)) {
    if (at.length < 2) continue;
    for (const row of at) { listingIds[row] = null; keptApart.push(`${named(rows[row].fields)}: kept as its own listing, because ${at.length} spaces of this file match his listing #${id}`); }
  }
  return { listingIds, keptApart };
}
