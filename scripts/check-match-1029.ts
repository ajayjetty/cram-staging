/**
 * EACH REQUIREMENT MET, UNMET OR UNVERIFIED, WITH ITS BAND (Stable 1.0 item 2, the owner's order 10-29). A build check ($0, no database, no
 * model): fails with what it found. On the acceptance test's own client (2,800 to 3,600 SF give or take 10%, up to $3.40 NNN give or take 5%,
 * medical office, at least one grade-level door) and cases like its spaces:
 *  - rent is a cap that gives by the band said: $3.50 meets against $3.40 at 5%, $4.15 does not (clientPage.ts verdictFor, bandTop);
 *  - use is judged from typed kinds (Criterion.anyOf against the listing's spaceUseKinds): office meets, industrial does not, none is
 *    unverified; the scorer judges it the same way (scoring.ts fits);
 *  - loading is a count (listings.gradeDoorCount, 0189): at least 1 meets, 0 does not, not stated is unverified;
 *  - each band is said with its need: "give or take 10% (2,520 to 3,960 sq ft)", "give or take 5% (up to $3.57)";
 *  - a band said is kept on each say (searchSays, 0189) and read back the same; the 10% "about" is not put in its place;
 *  - the reader passes the use's kinds and the door count, typed, and the save writes them;
 *  - a survey's copy keeps a need's tie to the door count (0190), so one made after the need was set reads as current; an older copy is
 *    judged by the need itself; a count changed since is said (documentSources.ts nowAsCopyHeld).
 * Not covered: what Claude passes for a band or the kinds is the model's choice; listings read before 0189 have no count until read again.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

const { verdictFor, bandTop } = await import("../server/verticals/realestate/clientPage");
const rq = await import("../server/verticals/realestate/requirement");
const { sayRowFacts, sayOfRow } = await import("../server/verticals/realestate/entities/searchParts");

// The requirement as the form gives it.
const { typed } = rq.criteriaFromArgs({ sfMin: 2800, sfMax: 3600, sizeTolerancePct: 10, rentMax: 3.4, rentTolerancePct: 5, structure: "nnn", towns: ["Oakridge", "Cedar Bluff"], kind: ["office"] });
if (typed.rent?.tolerance !== 0.05 || typed.size?.tolerance !== 0.1 || typed.rent?.around) fails.push(`the bands said are not kept as the needs' bands: rent ${typed.rent?.tolerance}, size ${typed.size?.tolerance}`);
// Kept on its say and read back the same.
const back = sayOfRow(sayRowFacts(typed).say, [], []);
if (back?.rent?.tolerance !== 0.05 || back?.size?.tolerance !== 0.1) fails.push(`a band is lost when its say is read again: rent ${back?.rent?.tolerance}, size ${back?.size?.tolerance}`);
const read = rq.readRequirement({ criteria: [typed], needs: {}, said: "" });
const crit = (a: string) => (read.criteria as Array<Record<string, unknown>>).find((c) => c.attribute === a) as never;
const size = crit("sizeSf") as { tolerance?: number }, rent = crit("rentPerSf") as { tolerance?: number }, use = crit(rq.USE_KINDS_READ);
if (size?.tolerance !== 0.1 || rent?.tolerance !== 0.05) fails.push(`the needs give by other bands than said: size ${size?.tolerance}, rent ${rent?.tolerance}`);
if (!use) fails.push("the kinds of space their use is are not a need");

// Each space as the page judges it.
const p = (o: Record<string, unknown>) => ({ address: "x", town: "Oakridge", state: null, zip: null, spaceUse: "Medical Office", sfMin: 3000, sfMax: 3000, rentMin: 3.2, rentMax: 3.2, leaseStructure: "NNN", availability: null, clearHeightFt: null, dockDoors: null, gradeDoors: null, parking: null, yearBuilt: null, ...o }) as never;
const v = (c: unknown, o: Record<string, unknown>, a: Record<string, unknown> = {}) => verdictFor(c as never, p(o), a as never);
const rentC = { ...rent, structure: "NNN" };
if (v(rentC, { rentMin: 3.5 }) !== "meets" || v(rentC, { rentMin: 4.15 }) !== "misses" || bandTop(3.4, 0.05) !== 3.57) fails.push("rent is not judged against its cap and band ($3.50 meets at $3.40 give or take 5%; $4.15 does not)");
if (v(use, {}, { _useKinds: "medical,office" }) !== "meets" || v(use, {}, { _useKinds: "industrial" }) !== "misses" || v(use, {}, {}) !== null) fails.push("use is not judged from the typed kinds (office meets, industrial does not, none is unverified)");
const loading = rq.tiedCriterion("grade-level-loading", "grade-level loading", { field: "gradeDoorCount", test: "at_least", number: 1 });
const at = (n: unknown) => v({ ...loading, mustHave: true }, {}, { "feature:grade-level-loading": n });
if (at(1) !== "meets" || at(0) !== "misses" || at(null) !== null) fails.push("loading is not judged from the door count (1 meets, 0 does not, none is unverified)");

// The scorer judges use the same way.
const sc = src("server/research/scoring.ts");
if (sc.indexOf("if (c.mustHave && !fits(raw, c))") < 0 || sc.indexOf("const matches = fits(raw, c);") < 0) fails.push("the scorer judges a list need by equal words, not any of its kinds");

// Each band said with its need.
const rows = rq.requirementRows(read);
const said = (l: string) => rows.find((r) => r.label === l)?.value ?? "";
if (!said("size").includes("give or take 10% (2,520 to 3,960 sq ft)") || !said("rent per square foot").includes("give or take 5% (up to $3.57)")) fails.push(`the bands are not said with their needs: "${said("size")}" / "${said("rent per square foot")}"`);

// The read and the save carry the kinds and the count, typed.
const hb = src("server/verticals/realestate/uploadV2/handback.ts"), sv = src("server/verticals/realestate/uploadV2/save.ts"), pr = src("server/verticals/realestate/uploadV2/prompt.ts");
if (hb.indexOf("grade_door_count: count,") < 0 || hb.indexOf("space_use_kinds: useKinds,") < 0 || pr.indexOf('"grade_door_count": how many grade-level doors, a count') < 0 || pr.indexOf('"space_use_kinds": the kinds of space') < 0) fails.push("the reader does not pass the use's kinds and the door count, typed");
// The kinds by the reference table first (the owner's ruling 10-30, spaceUseTable.ts), else the read's own.
if (sv.indexOf("spaceUseKinds: kindsOfSpaceUse(v(s.space_use)) ?? (s.space_use_kinds?.value?.length ? s.space_use_kinds.value : null)") < 0 || sv.indexOf("gradeDoorCount: whole(v(s.grade_door_count))") < 0) fails.push("the save does not write the use's kinds and the door count");
if (src("drizzle/migrations/0189_grade_door_count.sql").split("ADD COLUMN IF NOT EXISTS").length !== 5) fails.push("0189 does not add the count on both listing tables and the two bands on searchSays");

// A survey made after the need is set reads as current (the build lane's before and after, 10-29: every survey read "requirement changed
// after it was made: grade-level loading at least 1"): its copy, written and read back through the document's own need columns, is the
// search's needs again. An older copy, kept without the tie (before 0190), is compared by the need itself; a door count changed since is said.
const { deliverableRequirementFeatures } = await import("../drizzle/schema");
const { getTableColumns } = await import("drizzle-orm");
const { featureFacts, featureOf } = await import("../server/verticals/realestate/entities/searchParts");
const { requirementChange, nowAsCopyHeld } = await import("../server/verticals/realestate/documentSources") as typeof import("../server/verticals/realestate/documentSources") & { nowAsCopyHeld?: (c: unknown, n: unknown) => unknown };
const { readingOfFacts } = await import("../server/verticals/realestate/entities/search");
const cols = new Set(Object.keys(getTableColumns(deliverableRequirementFeatures)));
const keptAs = (f: Record<string, unknown>) => Object.fromEntries(Object.entries(f).filter(([k]) => cols.has(k)));
const blank = Object.fromEntries(["sizeMinSf", "sizeMaxSf", "sizeAbout", "sizeClass", "rent", "rentFloor", "rentAround", "rentStretch", "rentClass", "budget", "budgetAllIn", "budgetAround", "budgetStretch", "budgetTolerancePct", "budgetClass", "price", "priceMin", "priceStretchTo", "priceClass", "clearHeightFt", "clearHeightPreferFt", "clearHeightClass", "dockDoors", "dockDoorsPrefer", "dockDoorsClass", "parkingSpaces", "parkingPrefer", "parkingClass", "areas", "areasBetween", "downtownAreas", "areasClass", "moveInBy", "moveInClass", "otherKinds", "uses", "exclusions", "placeRules", "notUsed", "conflicts", "unreadWords"].map((k) => [k, null]));
const needsAt = (doors: number) => ({ ...blank, sizeMinSf: 2800, sizeMaxSf: 3600, sizeTolerancePct: 10, sizeClass: "must", rent: { value: 3.4, unit: "per_sf_month", basis: "nnn" }, rentTolerancePct: 5, rentClass: "must", kinds: ["office"],
  features: [{ key: "grade-level-loading", label: "grade-level loading", field: "gradeDoorCount", test: "at_least", valueNumber: doors, class: "must" }] }) as never as Parameters<typeof readingOfFacts>[0];
const copyOf = (t: ReturnType<typeof needsAt>, keep: (f: Record<string, unknown>) => Record<string, unknown>) => ({ ...t, features: (t.features ?? []).map((f) => featureOf(keep(featureFacts(f as never)) as never)) }) as typeof t;
const judged = (copy: ReturnType<typeof needsAt>, now: ReturnType<typeof needsAt>) => requirementChange({ reading: readingOfFacts(copy), classed: true }, readingOfFacts(typeof nowAsCopyHeld === "function" ? nowAsCopyHeld(copy, now) as typeof now : now));
const made = copyOf(needsAt(1), keptAs);
if (!["field", "test", "valueNumber", "valueText", "valueBool"].every((k) => cols.has(k)) || made.features?.[0]?.field !== "gradeDoorCount") fails.push("a document's copy of a need drops its tie to the listing field");
const same = judged(made, needsAt(1));
if (same) fails.push(`a survey made after the need was set reads as out of date: "${same}"`);
const old = judged(copyOf(needsAt(1), ({ field: _f, test: _t, valueNumber: _n, valueText: _x, valueBool: _b, ...rest }) => rest), needsAt(1));
if (old) fails.push(`an older survey, its copy kept before the tie was, reads as out of date: "${old}"`);
if (!judged(made, needsAt(2))) fails.push("a door count changed after the survey was made is not said");

if (fails.length) { console.error(`check-match-1029: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-match-1029: each requirement met, unmet or unverified from typed values; rent and size give by the band said, kept on each say and said with the need");
process.exit(0);
