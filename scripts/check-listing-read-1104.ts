/**
 * A READ OF HIS LISTINGS DOES WHAT ITS REFUSAL SAYS (DECISIONS 1el, route-26452 on 052072358). A build check, $0, no database, no model:
 * queryTool.ts listingReadRefusal, the one gate for a market_listing read.
 *  1. Taken: by #id; by where on address or space (eq, contains), where or anyOf; describe alone (the kind's fields, no listing read).
 *  2. Still match's or compare's: a text search, another field, a sort.
 *  3. A refusal names the fields as the kind has them (space, never "suite"), and a field it does not have by its name.
 *  4. A refused read is a call not run (DECISIONS 1em 4): query_records' door marks the whole call refused (notDone.ts refusedCall), the loop
 *     adds it to notRunCalls, so the turn never says it done. 26452's route showed it done.
 * Red on 052072358: describe was refused and the refusal said "address or suite" (26452: five tries, none taken).
 *   env -u DATABASE_URL npx tsx scripts/check-listing-read-1104.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { listingReadRefusal } = await import("../server/records/queryTool");
const fails: string[] = [];
const taken = (what: string, args: Record<string, unknown>) => { const r = listingReadRefusal({ kind: "market_listing", ...args } as never); if (r) fails.push(`${what} was refused: ${r}`); };
const refused = (what: string, args: Record<string, unknown>, says: string[]) => {
  const r = listingReadRefusal({ kind: "market_listing", ...args } as never);
  if (!r) { fails.push(`${what} was taken`); return; }
  for (const w of says) if (!r.includes(w)) fails.push(`${what}: the refusal does not name ${w} (${r})`);
  // The fields it offers (before any "; not taken"): space, never "suite"; a wrong key of the call is named back as the call sent it.
  if (r.split(";")[0].split(".")[0].includes("suite")) fails.push(`${what}: the refusal offers suite, a field the listing does not have (${r})`);
};
// 1.
taken("by #id", { ids: [4410] });
taken("where address and space contain", { where: [{ field: "address", op: "contains", value: "1755 Lorimer" }, { field: "space", op: "contains", value: "610B" }] });
taken("where address is", { where: [{ field: "address", op: "eq", value: "1755 Lorimer Street" }] });
taken("anyOf on space", { anyOf: [[{ field: "space", op: "eq", value: "610B" }], [{ field: "space", op: "eq", value: "610" }]] });
taken("describe alone (26452 call 12)", { describe: true });
// 2 and 3: 26452's other calls, as sent.
refused("a text search (26452 call 3)", { text: "1755 Lorimer Street 610B" }, ["text", "space"]);
refused("where on suite (26452 call 6)", { where: [{ field: "address", op: "contains", value: "1755 Lorimer" }, { field: "suite", op: "contains", value: "610B" }] }, ["not a listing's name field: suite", "space"]);
refused("address and suite as inputs (26452 call 9)", { address: "1755 Lorimer Street", suite: "610B" }, ["address", "space"]);
refused("where on its building's address (26452 call 15)", { where: [{ field: "propertyId.address", op: "eq", value: "1755 Lorimer Street" }] }, ["propertyId.address"]);
refused("a sort", { ids: [4410], sort: [{ field: "rentPsf", dir: "asc" }] }, ["sort"]);
// 4: 26452 call 3 (the text search), through the door the loop runs it in.
{
  const { withNotDone } = await import("../server/_core/notDone");
  const { runQueryRecords } = await import("../server/records/queryTool");
  const { kindsFor } = await import("../server/records/registry");
  const { moduleById } = await import("../server/verticals/registry");
  const kinds = kindsFor(moduleById("realestate") as never);
  const run = (args: Record<string, unknown>) => withNotDone(() => runQueryRecords(36, { kind: "market_listing", ...args } as never, kinds as never, "UTC"));
  const r = await run({ text: "1755 Lorimer Street 610B" });
  if (r.refused !== true) fails.push(`26452 call 3: the refused read is not marked refused (${JSON.stringify({ refused: r.refused, notDone: r.notDone })})`);
  const k = await run({ kind: "no_such_kind" });
  if (k.refused !== true) fails.push("a read of a kind there is not is not marked refused");
}
if (fails.length) { console.error(`check-listing-read-1104: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-listing-read-1104: pass (a listing is read by #id, by address or space, or described; a refusal names space and a field it lacks; a refused read is a call not run)");
process.exit(0);
