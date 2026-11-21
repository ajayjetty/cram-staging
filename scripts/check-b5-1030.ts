/**
 * NAMES AND PLACES IN AN ANSWER COME FROM THE RECORDS (B5, the owner's build-1030; inv-1029 (h): the survey turn said "started the survey for a
 * contact not on file" for Northwind Dental, on file; the survey's cover said "in the San Carlos, Belmont and Redwood City area", the client's
 * towns, while no space on it had a town on file). A build check ($0, no database, no model): fails with what it found.
 *  - a name marker names a record of any kind by its own kind ({{client_search:1744}}, {{deal:422}}); one whose kind holds no record by that
 *    #id while exactly one record this turn's calls named has it is that record (recordsNamed walks nested arguments); a failed read is never
 *    said to be not on file;
 *  - the cover is handed no place or size of the client's, and the survey's own towns only; with none on file it is told to name no place.
 * Not covered: the model's words in the cover (its own call); the database read of a name (scripts run on a copy).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const nm = await import("../server/nameMarkers");
const named = nm.recordsNamed([{ args: { document: "survey", survey: { dealId: 422, listings: [225051, 225127], searchId: 1744 } } }, { args: { kind: "client_search", view: "ranking", targetId: "1744" } }, { args: { ids: [422], kind: "deal" } }]);
for (const k of ["deal:422", "client_search:1744"]) if (!named.includes(k)) fails.push(`the turn's calls named ${k}; recordsNamed found ${JSON.stringify(named)}`);
if (!/\{\{<its kind>:<#id>\}\}/.test(nm.NAME_MARKER_RULE) || !nm.NAME_MARKER_RULE.includes("{{client_search:1744}}")) fails.push("the marker rule does not name a record by its own kind");
const src = readFileSync("server/nameMarkers.ts", "utf8");
if (src.indexOf('return { unread: true };') < 0 || src.indexOf('"a name that could not be read just now"') < 0) fails.push("a failed read is said to be not on file");
if (src.indexOf("const same = named.filter((k) => k.endsWith(`:${id}`) && k !== `${kind}:${id}`);") < 0 || src.indexOf("if (same.length === 1)") < 0) fails.push("a marker of the wrong kind is not matched to the one record of the turn with that #id");
// Item 2.13: renderMarkers hands the turn's records to withNames.
if (readFileSync("server/chatRouter.ts", "utf8").indexOf("markers.renderMarkers(input.biz.id, gated.answer, markers.recordsNamed(steps as never)") < 0) fails.push("the answer's markers are not given the turn's records");

const { buildCoverPrompt } = await import("../server/verticals/realestate/availabilitySurvey");
const blank = Object.fromEntries(["sizeAbout", "sizeTolerancePct", "rentFloor", "rentAround", "rentStretch", "rentTolerancePct", "budget", "budgetAllIn", "budgetAround", "budgetStretch", "budgetTolerancePct", "budgetClass", "price", "priceMin", "priceStretchTo", "priceClass", "clearHeightFt", "clearHeightPreferFt", "clearHeightClass", "dockDoors", "dockDoorsPrefer", "dockDoorsClass", "parkingSpaces", "parkingPrefer", "parkingClass", "areasBetween", "downtownAreas", "moveInBy", "moveInClass", "kinds", "otherKinds", "exclusions", "placeRules", "features", "notUsed", "conflicts", "unreadWords"].map((k) => [k, null]));
const typed = { ...blank, sizeMinSf: 2500, sizeMaxSf: 3500, sizeClass: "must", rent: { value: 4.5, unit: "per_sf_month", basis: "modified_gross" }, rentClass: "must", areas: ["Belmont", "San Carlos", "Redwood City"], areasClass: "must", uses: ["medical office"] };
const prop = (address: string) => ({ address, town: null, spaces: [{ sf: "2,550", rate: "$3.75/SF/mo" }] });
const prompt = buildCoverPrompt({ name: "Juniper Commercial" } as never, { clientName: "Northwind Dental", requirement: { typed }, properties: [prop("570 El Paseo Real"), prop("400 Seagate Ct")] } as never, { propertyCount: 2, spaceCount: 2 } as never);
for (const town of ["Belmont", "San Carlos", "Redwood City"]) if (prompt.includes(town)) fails.push(`the cover is handed the client's town ${town}`);
if (/2,500|3,500/.test(prompt)) fails.push("the cover is handed the client's size");
if (!prompt.includes("- Cities: no town is on file for these spaces; name no city, town or area")) fails.push("with no town on file the cover is not told to name no place");
const withTown = buildCoverPrompt({ name: "Juniper Commercial" } as never, { clientName: "Northwind Dental", requirement: { typed }, properties: [{ ...prop("400 Seagate Ct"), town: "Redwood City" }] } as never, { propertyCount: 1, spaceCount: 1 } as never);
if (!withTown.includes("- Cities, from the addresses: Redwood City")) fails.push("a space's own town is not handed to the cover");
if (fails.length) { console.error(`check-b5-1030: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-b5-1030: a name marker names any record by its kind (or the turn's one record with its #id); a survey's cover gets only its own rows' towns");
process.exit(0);
