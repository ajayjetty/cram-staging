/**
 * NEAR MISSES, THE MATCH CARD AND THE REPLY CHECK (the plan 11-02, step 9; the owner's near-miss ruling of 11-02, reading B; keys K9, K9B). A
 * build check ($0, no database, no model): fails with what it found.
 *  1. A near miss misses exactly one of rent, size or move-in, every other core requirement on file and met; a town or a use missed is not a
 *     fit; no size band. Its gap is said, and near misses come closest first.
 *  2. The card is titled by its fits and lists fits, rent not on file, near misses, the rest, each row a short verdict.
 *  3. (The reply check moved to the testing lane, the desk 11-02.)
 *  4. THE BANNED LIST: the old card title (listings read) and the old size band in the verdict, at 0.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
// parse-only: our own source files' text, read by this build check only
const M = readFileSync("server/verticals/realestate/match.ts", "utf8");

// 1 and 2, on made listings (no database): matchListings over typed fields.
const { matchListings, matchCardOf } = await import("../server/verticals/realestate/match");
const L = (id: number, f: Record<string, unknown>) => ({ id, fileName: "t.xlsx", fields: { address: `${id} Test St`, town: "Mountain View", spaceUse: "Office/Medical", spaceUseKinds: ["medical", "office"], leaseBasis: "NNN", ...f } as never });
const search = { id: 1, label: "Test Client", typed: {
  sizeMinSf: 2000, sizeMaxSf: 5500, sizeClass: "must", rent: { value: 4.5, unit: "per_sf_month" }, rentClass: "must", areas: ["Mountain View"], areasClass: "must", kinds: ["medical"],
} as never };
const listings = [
  L(1, { sfMin: 1500, sfMax: 3000, maxContigSf: 3000, rentMonthMin: 3.0, rentMonthMax: 3.0 }), // fit
  L(2, { sfMin: 1000, sfMax: 2600, maxContigSf: 2600 }), // rent not on file
  L(3, { sfMin: 1500, sfMax: 4000, maxContigSf: 4000, rentMonthMin: 5.0, rentMonthMax: 5.0 }), // near miss: $0.50 over
  L(4, { sfMin: 1000, sfMax: 1644, maxContigSf: 1644, rentMonthMin: 4.25, rentMonthMax: 4.25 }), // near miss: 356 SF under, no band
  L(5, { sfMin: 890, sfMax: 890 }), // size missed and rent not on file: not a fit
  L(6, { sfMin: 1500, sfMax: 3000, maxContigSf: 3000, rentMonthMin: 3.0, rentMonthMax: 3.0, town: "Palo Alto" }), // town missed: not a fit
  L(7, { sfMin: 1500, sfMax: 3000, maxContigSf: 3000, rentMonthMin: 3.0, rentMonthMax: 3.0, spaceUseKinds: ["retail"] }), // use missed: not a fit
];
const out = matchListings(search as never, listings);
const ids = (rows: Array<{ listingId: number }>) => rows.map((r) => r.listingId).join(",");
if (ids(out.fit) !== "1") fails.push(`fit: ${ids(out.fit)}, not 1`);
if (ids(out.sizeFitsNoRent) !== "2") fails.push(`rent not on file: ${ids(out.sizeFitsNoRent)}, not 2`);
if (ids(out.nearMiss) !== "3,4") fails.push(`near misses closest first: ${ids(out.nearMiss)}, not 3 ($0.50 over, 11%) then 4 (356 SF under, 18%)`);
if (out.nearMiss.map((r) => r.gap?.said).join("|") !== "$0.50 over|356 SF under") fails.push(`near-miss gaps: ${out.nearMiss.map((r) => r.gap?.said).join("|")}`);
for (const n of [5, 6, 7]) if (!out.notFit.some((r) => r.listingId === n)) fails.push(`listing ${n} (size with rent not on file, town missed, use missed) is not a fit under the ruling`);
const card = matchCardOf(out, "11-02");
if (card.title !== "Test Client: 1 fit") fails.push(`card title: "${card.title}", not the count of fits`);
if ((card.rows as Array<{ id: number }>).slice(0, 4).map((r) => r.id).join(",") !== "1,2,3,4") fails.push("card order is not fits, rent not on file, near misses (closest first), the rest");
if ((card.rows as Array<{ meta: string }>)[2]?.meta !== "Near miss · $0.50 over") fails.push(`a near miss's card row: "${(card.rows as Array<{ meta: string }>)[2]?.meta}"`);

// 4. THE BANNED LIST.
const BANNED: Array<[string, string]> = [
  ["spaces matched`", "the card titled by the listings read"],
  ["NEAR_SIZE)", "the size band in the near-miss verdict"],
  ['j.kind === "size_far"', "the size band's far kind deciding the verdict"],
];
for (const [s, what] of BANNED) if (M.indexOf(s) >= 0) fails.push(`match.ts: ${what} is back ("${s}")`);

if (fails.length) { console.error(`check-match-card-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-match-card-1102: PASS. Near misses by the owner's ruling (rent, size or move-in, everything else on file, no band), with gaps, closest first; the card titled by fits in its order with short verdicts; 3 banned old paths at 0.");
process.exit(0);
