/**
 * THE DOCUMENT BESIDE THE CHAT (documentPanel.ts; desk ruling (a), 11-05). A build check, $0, no database, no model:
 *   1. a field's source is read from its typed `field` by the typed lists: a deal term, a record's field, or the paper's own text;
 *   2. a paper's line of versions, from any one of them: the newest first, then every earlier one it superseded, none dropped and none
 *      read twice (a loop in the pointers stops).
 * Each shown failing first on a made-up case.
 *   env -u DATABASE_URL npx tsx scripts/check-document-panel-1105.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { sourceOf, versionLine } = await import("../server/verticals/realestate/documentPanel");

const fails: string[] = [];
// 1. Sources.
if (sourceOf("baseRate").kind !== "term") fails.push("baseRate is a deal term, read as something else");
if (sourceOf("$clientName").kind !== "record") fails.push("$clientName is a record's field, read as something else");
if (sourceOf("optional").kind !== "own" || sourceOf(null).kind !== "own") fails.push("a field with no source is not read as the paper's own text");
{ const r = sourceOf("baseRate"); if (r.kind !== "term" || !r.figure || !r.units.length || !r.bases.length) fails.push("baseRate's edit does not carry its figure, units and bases"); }
{ const d = sourceOf("securityDeposit"); if (d.kind !== "term" || d.units.join(",") !== "usd,months_of_rent") fails.push("a deposit's units are not dollars or months of rent"); }
{ const a = sourceOf("$propertyAddress"); if (a.kind !== "record" || a.on?.record !== "property" || a.on.fact !== "address") fails.push("$propertyAddress is not edited on the building's address"); }
{ const n = sourceOf("$clientName"); if (n.kind !== "record" || n.on !== null) fails.push("$clientName is edited from the panel; it depends on the deal's sides and is changed where it lives"); }
// Red first: a made-up term that is in neither list is the paper's own.
if (sourceOf("notATerm").kind !== "own") fails.push("a field naming no term or record field was read as having a source");

// 2. Versions. #1 superseded by #2, #2 by #3; #4 is another paper; #5 also superseded by #3 (two earlier drafts of one).
const rows = [
  { id: 1, supersededById: 2, createdAt: "2026-11-01" }, { id: 2, supersededById: 3, createdAt: "2026-11-02" },
  { id: 3, supersededById: null, createdAt: "2026-11-03" }, { id: 4, supersededById: null, createdAt: "2026-11-01" },
  { id: 5, supersededById: 3, createdAt: "2026-11-02T12:00" },
];
const ids = (from: number) => versionLine(rows, from).map((r) => r.id).join(",");
if (ids(1) !== "3,5,2,1") fails.push(`the line from #1 is ${ids(1)}, not 3,5,2,1 (newest first, then each earlier one)`);
if (ids(3) !== ids(1)) fails.push("the line read from the newest differs from the line read from the oldest");
if (ids(4) !== "4") fails.push(`a paper with no versions reads ${ids(4)}`);
if (versionLine(rows, 99).length) fails.push("a paper not among his read as a line");
// A loop in the pointers (a data fault) stops instead of running forever.
const loop = [{ id: 7, supersededById: 8, createdAt: "a" }, { id: 8, supersededById: 7, createdAt: "b" }];
if (versionLine(loop, 7).length !== 2) fails.push("a loop of supersede pointers was not stopped with each version once");

if (fails.length) { console.error(`check-document-panel-1105: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-document-panel-1105: pass (field sources by the typed lists; version lines newest first, every earlier one once)");
process.exit(0);
