// OBSOLETE READ TOOLS STAY GONE (step 1, the owner's architecture, 10-21): query_records is the one read of his records.
// Fails the build if the old read tools' files, imports, symbols or name come back anywhere in the code, or if
// query_records is defined more than once. Runs in `pnpm build` before the boot check (which prints what is registered).
import { codeGrep } from "./codeGrep.mjs";
import { existsSync } from "node:fs";

const CODE = ["server", "shared", "client/src", "scripts", "tests"];
const grep = (args) => {
  // Searched by our own walker, not git: the live build has no .git (scripts/codeGrep.mjs).
  const flags = new Set(args.filter((a) => a === "-E" || a === "-F" || a === "-w"));
  const pattern = args.filter((a) => a !== "-E" && a !== "-F" && a !== "-w").pop();
  return codeGrep(pattern, { E: flags.has("-E"), F: flags.has("-F"), w: flags.has("-w"), dirs: CODE, exclude: ["scripts/check-obsolete-reads.mjs", "scripts/print-tools.ts", "scripts/codeGrep.mjs"] });
};
const fails = [];
for (const f of ["server/records/find.ts", "server/records/query.ts"]) if (existsSync(f)) fails.push(`${f} exists`);
const imports = grep(["-E", String.raw`records/find["']|records/query["']|from ["']\./(find|query)["']|import\(["']\./(find|query)["']\)`]);
if (imports) fails.push(`imports of the old read files:\n${imports}`);
const OLD = ["FIND_RECORDS", "execFindRecords", "findRecordsSpec", "runFind", "execQueryRecords", "runQuery", "rememberMatched", "narrowedToLast", "leftOutUnlessAsked", "FindArgs", "FindResult"];
const symbols = grep(["-w", "-E", OLD.join("|")]);
if (symbols) fails.push(`old read-tool symbols:\n${symbols}`);
const name = grep(["-F", "find_records"]);
if (name) fails.push(`the name find_records:\n${name}`);
// query_records is defined in one place only: server/records/queryRecords.ts (QUERY_RECORDS_TYPED).
const defs = grep(["-E", String.raw`(const|let|var)[[:space:]]+[A-Za-z_]+[[:space:]]*=[[:space:]]*["']query_records["']|name:[[:space:]]*["']query_records["']`]).split("\n").filter(Boolean);
// The name a library row is pinned to (shared/playbooks/runnable.ts READ_DOOR, beside RECORD_DOOR = "change_record") names the
// tool for the client and the server alike; it defines nothing.
const named = (l) => l.startsWith("shared/playbooks/runnable.ts:") && l.includes("export const READ_DOOR = ");
// A call of the tool, as a round's tool_use block names it (a test's fixture of a model round), calls it; it defines nothing.
const called = (l) => l.includes("tool_use");
const elsewhere = defs.filter((l) => !l.startsWith("server/records/queryRecords.ts:") && !named(l) && !called(l));
if (defs.filter((l) => !named(l) && !called(l)).length !== 1 || elsewhere.length) fails.push(`query_records must be defined once, in server/records/queryRecords.ts; found:\n${defs.join("\n") || "(none)"}`);
if (fails.length) { console.error(`obsolete read tools: FAIL\n${fails.join("\n\n")}`); process.exit(1); }
console.log("obsolete read tools: none (find.ts, query.ts, their imports, symbols and the name find_records are gone; query_records is defined once)");
