/**
 * EVERY SAVED LIST IS READ WHOLE (FIX4 B, the owner 11-01: "a read of a saved shortlist returns its spaces and their buildings, from the
 * shortlist record; fix the read for every saved list, not just this one"; the desk: a build check that every list kind with child rows is
 * read whole). For every contract that names a parent (defineEntity `parent`):
 *   1. it declares how it is read with that record: "whole" (a part of it, carried by every read of it: records/childRecords.ts), or apart
 *      with why (a reason of at least three words);
 *   2. a child kept apart is a kind query_records reads on its own, in the trade's record kinds: rows no read can reach would be cut;
 *   3. every read carries the parts: query_records attaches partsOf to the rows of every read with no select (queryTool.ts), and the
 *      Oct 4 shortlist's own case holds by declaration (a ranking's rows are read whole, with their listing and its building).
 * Each child is listed with how it is read (--list); any finding fails the build. Reads the registry only: no database, no model call.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const { allContracts } = await import("../server/entities/registry");
const { kindsFor } = await import("../server/records/registry");
const { REAL_ESTATE_MODULE } = await import("../server/verticals/realestate/index");
const { wholeChildrenOf } = await import("../server/records/childRecords");
const found: string[] = [];
const listed: string[] = [];
const readable = new Set(kindsFor(REAL_ESTATE_MODULE as never).flatMap((k) => (k as { entities?: string[] }).entities ?? []));
for (const c of await allContracts()) {
  const p = c.parent as { fact: string; to: () => { name: string }; read?: "whole" | { apart?: string } } | undefined;
  if (!p) continue;
  const where = `${p.to().name} <- ${c.name}`;
  if (p.read === "whole") { listed.push(`whole  ${where}`); continue; }
  const why = typeof p.read === "object" ? String(p.read.apart ?? "").trim() : "";
  if (why.split(/\s+/).length < 3) { found.push(`${where}: declares neither "whole" nor apart with why`); continue; } // parse-only: our own reason's words, counted
  if (!readable.has(c.name)) found.push(`${where}: kept apart, yet no record kind reads ${c.name} on its own (its rows would be cut)`);
  listed.push(`apart  ${where}  (${why})`);
}
const tool = readFileSync("server/records/queryTool.ts", "utf8");
if (tool.indexOf("if (!typed.select?.length && out.rows.length) {") < 0 || tool.indexOf("partsOf(businessId, c, ids)") < 0) found.push("query_records does not attach the parts to every read with rows");
const rankingRows = (await wholeChildrenOf({ name: "search_ranking" })).map((x) => x.name);
if (rankingRows.indexOf("search_ranking_row") < 0) found.push("a ranking's rows (search_ranking_row) are not read with it");
console.log(`check-parts-read-1031: ${listed.length} child kind(s): ${listed.filter((x) => x.startsWith("whole")).length} read whole with their record, ${listed.filter((x) => x.startsWith("apart")).length} apart, each read by its own kind`);
if (process.argv.includes("--list")) console.log(listed.join("\n"));
for (const x of found) console.log(`  ${x}`);
if (found.length) { console.log(`check-parts-read-1031: ${found.length} finding(s). FAIL`); process.exit(1); }
console.log("check-parts-read-1031: PASS");
process.exit(0);
