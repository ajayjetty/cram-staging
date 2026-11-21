/**
 * A CLIENT'S SEARCH ON ONE STRICT TOOL AND THE OLD PATH GONE (the plan 11-02, step 4; ORDER.md S2; the desk's rulings Q1 (a) and Q2 (a)). A
 * build check ($0, no database, no model): fails with what it found.
 *  1. save_search: each input required, none nullable, 0 optional fields and 0 unions, nothing Claude's strict mode refuses; a job the router
 *     reaches (server/router/jobs.ts TOOL_AREA).
 *  2. Its named need's field goes as the account's own enum (chatRouter.ts withFieldEnum), every other part as it was.
 *  3. client_search op open and op add are off change_record's list (internal) and marked save_search's own (OpSpec.tool): change_record
 *     refuses them; save_search's own call runs them (byTool).
 *  4. S2's typed lists land on the search's own facts (searchPatchOf), each by its typed slot: bounds, a per-year rent to its month, give or
 *     take, a price's stretch, move-in with its precision and class, named needs with their test and value, needs no field holds, the role
 *     kind beside his words; a part that does not fit is named back.
 *  5. A person's kind of role at a client is a typed column (contactTies.roleKind, migration 0223, additive), carried on a merge.
 *  6. THE BANNED LIST: no text Claude reads, anywhere in the server, sends a search's open or add through change_record.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
// parse-only: our own source files' text, read by this build check only
const src = (p: string) => readFileSync(p, "utf8");

// 1. The tool, strict and up front.
const { SEARCH_TOOL_CAPABILITIES, searchPatchOf } = await import("../server/verticals/realestate/capabilities/searchTools");
const { toolSchemaOf } = await import("../server/toolSchema");
const { strictCost, strictForm, strictRefusals, unNullable } = await import("../server/_core/claudeBrain");
const { withFieldEnum } = await import("../server/chatRouter");
const { TOOL_AREA } = await import("../server/router/jobs");
const cap = SEARCH_TOOL_CAPABILITIES.find((c) => c.name === "save_search");
if (!cap) fails.push("save_search: no such tool");
else {
  const t = toolSchemaOf(cap.form, { strict: true });
  if (!t.strict) fails.push("save_search: its form does not convert to a strict schema");
  const sent = strictForm(unNullable(t.parameters as never));
  const cost = strictCost(sent);
  if (cost.optional || cost.unions) fails.push(`save_search: ${cost.optional} optional field(s) and ${cost.unions} union(s), not 0 and 0`);
  const off = strictRefusals(sent, "save_search");
  if (off.length) fails.push(`save_search: parts strict mode refuses: ${off.join(", ")}`);
  if (!TOOL_AREA.save_search) fails.push("save_search: no job: no area names it (TOOL_AREA)");
  // 2. The account's enum on the named need's field.
  const spec = { type: "function", function: { name: "save_search", parameters: t.parameters } } as never;
  const [withEnum] = withFieldEnum([spec], "save_search", ["namedNeeds", "field"], ["dockDoors", "extras.grade_doors", "hasHood"]);
  const f = (withEnum as { function: { parameters: { properties: { namedNeeds: { items: { properties: { field: { enum?: string[] } } } } } } } }).function.parameters.properties.namedNeeds.items.properties.field;
  if ((f.enum ?? []).join(",") !== "dockDoors,extras.grade_doors,hasHood") fails.push("the named need's field is not sent as the account's list");
  if (JSON.stringify((t.parameters as { properties: Record<string, unknown> }).properties.namedNeeds).indexOf("\"enum\":[\"dockDoors\"") >= 0) fails.push("the account's list was written into the tool's own form");
}

// 3. The moved ops are off change_record's list, each marked its tool's own.
const { SEARCH_OPS } = await import("../server/verticals/realestate/entities/searchOps");
for (const op of ["open", "add"]) {
  if ((SEARCH_OPS[op] as { tool?: string }).tool !== "save_search") fails.push(`client_search op ${op} is not marked save_search's own`);
  if (!SEARCH_OPS[op].internal) fails.push(`client_search op ${op} is still offered on change_record's list`);
}
if (src("server/verticals/realestate/capabilities/searchTools.ts").indexOf('{ byTool: "save_search" }') < 0) fails.push("save_search does not run the search's own ops");

// 4. The typed lists on the search's facts.
const base = { searchIds: [], clientId: [7], clientSaid: [], dealIds: [], newSearch: false, useWords: ["dental office"], kinds: ["medical", "office"], towns: ["Mountain View"], downtownTowns: [], between: [],
  bounds: [], moveIn: [], namedNeeds: [], featureNeeds: [], exclusions: [], placeRules: [], representatives: [], dropped: [] };
const one = searchPatchOf({ ...base,
  bounds: [
    { need: "size", bound: "at_least", figure: 2000, unit: "sf", basis: "none", class: "must", givePct: [10], allIn: false, words: "2,000" },
    { need: "size", bound: "at_most", figure: 5500, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: "5,500 feet" },
    { need: "rent", bound: "at_most", figure: 54, unit: "usd_per_sf_year", basis: "nnn", class: "flexible", givePct: [], allIn: false, words: "around $54 a foot a year NNN" },
    { need: "price", bound: "at_most", figure: 2400000, unit: "usd", basis: "none", class: "must", givePct: [], allIn: false, words: "up to 2.4M" },
    { need: "price", bound: "at_most", figure: 2600000, unit: "usd", basis: "none", class: "flexible", givePct: [], allIn: false, words: "could stretch to 2.6M" },
    { need: "budget", bound: "at_most", figure: 3, unit: "sf", basis: "none", class: "must", givePct: [], allIn: false, words: "three" },
  ],
  moveIn: [{ day: "2027-03-01", precision: "month", class: "must", words: "by March" }],
  namedNeeds: [{ field: "dockDoors", test: "at_least", valueNumber: [4], valueText: [], valueYesNo: [], preferNumber: [6], class: "must", words: "4 dock doors" }],
  featureNeeds: [{ key: "plumbing", class: "must", words: "plumbing for dental chairs" }, { key: "other", class: "preference", words: "a skylight" }],
  representatives: [{ contactId: 9, role: "finance", words: "CFO" }],
  dealIds: [41],
} as never);
const p = one.patch as Record<string, unknown>;
const want: Array<[string, unknown]> = [["sizeMinSf", 2000], ["sizeMaxSf", 5500], ["sizeTolerancePct", 10], ["rentValue", 4.5], ["basis", "nnn"], ["priceValue", 2400000], ["priceStretchTo", 2600000],
  ["moveInBy", { year: 2027, precision: "month", month: 3 }], ["moveInBySaid", "by March"], ["dealId", 41], ["areas", ["Mountain View"]], ["kinds", ["medical", "office"]], ["uses", ["dental office"]], ["clientId", 7], ["rentAround", true]];
for (const [k, v] of want) if (JSON.stringify(p[k]) !== JSON.stringify(v)) fails.push(`S2 to the search: ${k} is ${JSON.stringify(p[k])}, not ${JSON.stringify(v)}`);
const needs = JSON.stringify(p.needs);
for (const n of ['{"need":"rent","class":"flexible"}', '{"need":"move-in","class":"must"}', '{"need":"4 dock doors","class":"must","field":"dockDoors","test":"at_least","value":4,"prefer":6}',
  '{"need":"plumbing for dental chairs","class":"must","key":"plumbing","inNoField":true}', '{"need":"a skylight","class":"preference","inNoField":true}']) if (needs.indexOf(n) < 0) fails.push(`S2 to the search: need ${n} is not kept`);
if (JSON.stringify(p.representatives) !== '[{"contactId":9,"name":"","role":"CFO","roleKind":"finance"}]') fails.push(`S2 to the search: the representative is ${JSON.stringify(p.representatives)}`);
// A deal's terms have one path, S4 (the desk 11-02): S2 holds none.
if ("clientIncreaseCap" in p || JSON.stringify(cap?.form ? toolSchemaOf(cap.form, { strict: true }).parameters : {}).indexOf("increaseCap") >= 0) fails.push("save_search holds a deal term (the increase cap is save_round's)");
for (const s of ["sizeMinSf", "sizeMaxSf", "rentValue", "basis", "priceValue", "priceStretchTo", "moveInBy", "areas"]) if ((p.stated as string[]).indexOf(s) < 0) fails.push(`S2 to the search: ${s} is not named as said`);
if (!one.named.some((x) => x.indexOf("sf is not a unit of budget") >= 0)) fails.push("a unit off its need is not named back");
// Every part S2 maps is one the search's own forms take whole (the step 4 sanity run, 11-02: move-in, needs and representatives were turned
// back by the form as "not in the form it takes"): the open's and the add's forms parse it with no issue.
{
  const { opFormOf } = await import("../server/records/doors");
  const { SEARCH } = await import("../server/verticals/realestate/entities/search");
  const reps = { ...p, representatives: (p.representatives as Array<Record<string, unknown>>).map((r) => ({ ...r, name: "A Person" })) };
  for (const op of ["open", "add"]) {
    const r = opFormOf(SEARCH as never, SEARCH_OPS[op] as never).safeParse(reps);
    if (!r.success) fails.push(`S2's patch is not taken whole by client_search ${op}'s form: ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ").slice(0, 400)}`);
  }
}

// 5. The typed role kind.
if (src("drizzle/schema.ts").indexOf('roleKind: varchar("roleKind", { length: 24 })') < 0) fails.push("contactTies has no typed roleKind");
const mig = src("drizzle/migrations/0223_contact_tie_role_kind.sql");
if (!/ADD COLUMN IF NOT EXISTS "roleKind"/.test(mig) || /UPDATE|DELETE|DROP/i.test(mig.split("\n").filter((l) => !l.startsWith("--")).join("\n"))) fails.push("migration 0223 is not one additive column"); // parse-only: our own migration file
if (src("server/contactEntities.ts").indexOf("...(r.roleKind ? { roleKind: r.roleKind } : {})") < 0) fails.push("a merge does not carry the typed role kind");

// 6. THE BANNED LIST.
const BANNED: Array<[RegExp, string]> = [
  [/"kind":"client_search","op":"open"/, "change_record {\"kind\":\"client_search\",\"op\":\"open\"}"], // parse-only: our own source text
  [/kind client_search op (open|add)/, "change_record kind client_search op open/add"], // parse-only: our own source text
  [/client_search op (open|add)/, "client_search op open/add"], // parse-only: our own source text
  [/op add \(change_record kind client_search\)/, "op add (change_record kind client_search)"], // parse-only: our own source text
  [/op add on the one he means/, "op add on the one he means"], // parse-only: our own source text
  [/op open again with newSearch/, "op open again with newSearch"], // parse-only: our own source text
  // The client's cap on yearly increases: save_round only (the desk's ruling 5).
  [/clientIncreaseCap\{value,unit\}/, "a form that takes clientIncreaseCap{value,unit}"], // parse-only: our own source text
  [/clientIncreaseCap: (z\.object\(|INCREASE_CAP_FORM)/, "a form field clientIncreaseCap"], // parse-only: our own source text
];
// The cap's fields are not in the deal's update form (deal.ts update.forbidden): no change_record op takes them.
{
  const { DEAL } = await import("../server/verticals/realestate/entities/deal");
  for (const f of ["clientIncreaseCapValue", "clientIncreaseCapUnit"]) if (f in (DEAL.updateShape as Record<string, unknown>)) fails.push(`the deal's update form takes ${f}`);
}
const files: string[] = [];
const walk = (d: string) => { for (const n of readdirSync(d)) { const q = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(q).isDirectory()) walk(q); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) files.push(q); } }; // parse-only: source file names
walk("server");
for (const f of files) {
  src(f).split("\n").forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith("//") || t.startsWith("*")) return; // a comment is read by no model
    for (const [re, what] of BANNED) if (re.test(line)) fails.push(`${f}:${i + 1}: tells Claude to use the old path (${what})`);
  });
}

// ONLY THE GATE TRANSLATES A RECORDED CALL (the desk 11-02): no translation of an old call lives in the app; the app refuses it and points to
// its tool (the op's own tool, OpSpec.tool). The translation is the gate's own, scripts/gate/translate/moved-calls.ts (test tooling, in the
// repository since the gate moved in, DECISIONS 1ap and 1bl); it is the one place a moved-calls file may be, and no server file reaches it.
{
  const inTree: string[] = [];
  const scan = (d: string) => { for (const n of readdirSync(d)) { const q = join(d, n); if (n === "node_modules" || n.startsWith(".")) continue; if (statSync(q).isDirectory()) scan(q); else if (/^moved-calls\./.test(n)) inTree.push(q); } }; // parse-only: file names
  scan("server"); for (const n of readdirSync("scripts")) { const q = join("scripts", n); if (n === "gate" || n === "node_modules" || n.startsWith(".")) continue; if (statSync(q).isDirectory()) scan(q); else if (/^moved-calls\./.test(n)) inTree.push(q); } // the gate's own folder is its home
  if (inTree.length) fails.push(`a translation of recorded calls is in the app's tree: ${inTree.join(", ")}`);
  if (files.some((f) => src(f).indexOf("moved-calls") >= 0)) fails.push("a server file reaches the gate's translation of recorded calls");
}

if (fails.length) { console.error(`check-search-tool-1102: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log(`check-search-tool-1102: PASS. save_search strict with 0 optional and 0 unions, a job, its field the account's list; client_search open and add marked save_search's own, off change_record's list; S2's lists land on the search's typed facts; the role kind typed (0223, additive); ${BANNED.length} banned old-path texts at 0.`);
process.exit(0);
