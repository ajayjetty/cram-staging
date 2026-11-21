/**
 * THE LOOP'S OWN TOOLS READ A CALL AS THE FORM CLAUDE WAS SENT (toolgen, 11-04; COST-1104: resolve_entity refused 4 of 4 in the owner's 9 turns).
 * A build check, $0, no database, no model. Claude is sent each nullable field as optional (claudeBrain.ts unNullable), so a call leaves out
 * what it has nothing for; every place a call is checked must read it through argNulls.ts nullsAsTheFormTakes, the exact inverse.
 *   1. resolve_entity's three calls as Claude sends them (by value, by id, by shown, each with only its own fields) are taken; a wrong type
 *      is still refused, named.
 *   2. No loop tool's form in chatRouter.ts parses the raw arguments: each `<NAME>_FORM.safeParse(` there reads through nullsAsTheFormTakes
 *      (parse-only: our own source, the code text of the call).
 *   3. A read of his listings: each way query_records' line for market_listing names (records/queryTool.ts LISTING_READ_SAID) is taken by
 *      the read's own check (listingReadRefusal), and the T7 call (a where on an upload path, a limit) is refused and named in no way the line says.
 *   4. A client page with no listings (COST-1104 T7: fill_document called twice with no inputs) names match on the client's search first, the
 *      step that makes listing #ids, never the same call again with nothing new.
 * Shown failing first: the raw parse refuses the by-value call.
 *   env -u DATABASE_URL npx tsx scripts/check-own-tool-calls-1104.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readFileSync } from "node:fs";
const { RESOLVE_FORM } = await import("../server/loopForms");
const { nullsAsTheFormTakes } = await import("../server/argNulls");

const fails: string[] = [];
const asSent = (v: unknown) => RESOLVE_FORM.safeParse(nullsAsTheFormTakes(RESOLVE_FORM, v)).success;
// Red first: the raw parse (the old handler) refuses the call Claude sends.
if (RESOLVE_FORM.safeParse({ by: "value", kind: "contact", field: "name", value: "Pine Studio" }).success) fails.push("the raw parse took a call with fields left out: the check cannot tell");
for (const c of [{ by: "value", kind: "contact", field: "name", value: "Pine Studio" }, { by: "id", kind: "deal", id: 12 }, { by: "shown", n: 2 }]) if (!asSent(c)) fails.push(`resolve_entity refuses ${JSON.stringify(c)}, a call as Claude is sent the form`);
if (asSent({ by: "id", kind: "deal", id: "twelve" })) fails.push("resolve_entity took an id that is no number");

const { LISTING_READ_SAID, listingReadRefusal } = await import("../server/records/queryTool");
const said = [{ kind: "market_listing", ids: [7] }, { kind: "market_listing", where: [{ field: "address", op: "contains", value: "Harrow" }] },
  { kind: "market_listing", aggregate: { measure: "count" }, where: [{ field: "lastFileName", op: "eq", value: "march.xlsx" }] }, { kind: "market_listing", describe: true }];
for (const c of said) { const r = listingReadRefusal(c as never); if (r) fails.push(`a listings read the line names is refused: ${JSON.stringify(c)}: ${r}`); }
const t7 = { kind: "market_listing", where: [{ field: "listing_snapshot:listingId.documentId", op: "eq", value: 31 }], limit: 50 };
if (!listingReadRefusal(t7 as never)) fails.push("the T7 call (a where on an upload path, a limit) is taken: the line no longer says what the read takes");
// parse-only: our own text, the field the T7 call used
if (LISTING_READ_SAID.includes("listing_snapshot")) fails.push("the listings line names an upload path the read refuses");

const { passListingsNote, pageListingsSteps } = await import("../server/verticals/realestate/clientPageWork");
const note = passListingsNote(pageListingsSteps(5), "a client", "the page shows");
console.log(`client page, no listings: ${note.trim()}`);
const steps = pageListingsSteps(5);
if (steps[0]?.job !== "match" || steps[0]?.ids?.searchId !== 5) fails.push("a client page with no listings does not name match on its search first");

// parse-only: our own source, the text of each form parse
const src = readFileSync("server/chatRouter.ts", "utf8").split("\n");
src.forEach((line, i) => { if (/_FORM\.safeParse\(/.test(line) && !line.includes("nullsAsTheFormTakes(")) fails.push(`server/chatRouter.ts:${i + 1} parses a call without nullsAsTheFormTakes`); });

if (fails.length) { console.error(`check-own-tool-calls-1104: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-own-tool-calls-1104: pass (resolve_entity takes its three calls as sent; every form parse in chatRouter.ts reads as the form was sent)");
process.exit(0);
