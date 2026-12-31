/**
 * ONE RESOLVER, NO OTHER NAME MATCHING (MASTER 11-03 item 2.8, "one resolver + context"; IMPACT-2.8, passed by the checker). A build
 * check, $0, no database. It fails when:
 *  1. a deleted matcher, module hook or conversationState key is named anywhere in server/ outside server/resolver.ts;
 *  2. queryRecords' condition type check (conditionFits) accepts `contains` on a field the registry marks as identity;
 *  3. ilike, like, position(, similarity(, lower(, regexp_replace(lower or .toLowerCase() reads an identity column outside resolver.ts;
 *     and in code over rows already read, a compare (===, !==, includes) of a value lowercased whose line reads a field that names
 *     a record (an identity field's key, from the registry);
 *  4. shownListRows is written anywhere but server/shownList.ts (addTurnPrinted and addTurnShown's writer), or read anywhere but resolver.ts;
 *  5. resolver.ts itself does what rule 3 forbids;
 *  6. a conversationState key is registered that the known list does not hold (each kept key with its tag);
 *  7. a contract declares no identity list (the fields that name it; [] says nothing names it), so no kind goes unchecked by rule 3.
 * The identity columns are read from the registry (each contract's identity list), never listed here.
 * Each rule is first shown to fail on made-up text.
 *   env -u DATABASE_URL npx tsx scripts/check-one-resolver-1103.ts
 */
process.env.DOTENV_CONFIG_PATH = "/dev/null";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { getTableColumns, getTableName } from "drizzle-orm";

const RESOLVER = "server/resolver.ts";
const PRINTER = "server/shownList.ts";
/** Files that keep a name compare of their own, each with why it is no record resolution (IMPACT-2.8 section 3, "Left"). */
const LEFT: Record<string, string> = {
  "server/marketEntity.ts": "finds a business on Google Places by its name; it returns no record id of his",
};

/** The matchers 2.8 deletes, the module hooks, and the conversation keys that held lists and focus (IMPACT-2.8 section 4, rule 1). */
const DELETED_NAMES = [
  "titleKey", "closeContacts", "closeName", "closeByAWord", "lastWordSlip", "couldBeSame", "nameTakenAs", "nameKey", "nameNarrowed",
  "tenantsMatching", "findTenantsOnFile", "findInExports", "findFocus", "resolveDeal", "resolveDealLoosely", "findSearchFocus",
  "nameCouldBe", "partiesNamedLike", "rememberList", "lastListOf", "rememberStops", "rememberWrite", "writtenSince",
  "dealOfLastTurn", "dealsOfLastTurn", "readActiveClient", "findOnFile", "findInFiles", "CHAT_HISTORY_LABEL", "dealOfLastTurn",
  "clientOfLastTurn", "activeFromSearch", "activeFromDeal", "activeSearchNote", "pickSearchAnywhere", "askWhichClient",
];
/** Deleted names that are common words elsewhere, by their file: resolve.ts's scorer and lookup (marketEntity.ts keeps its own), lastList.ts's seenAt. */
const DELETED_IN: Array<[string, string]> = [["server/resolve.ts", "score"], ["server/resolve.ts", "resolveEntity"], ["server/verticals/realestate/lastList.ts", "seenAt"]];
const DELETED_KEYS = ["lastList", "seen", "stops", "filter", "uses", "lastWrite", "re.activeClient"];
/** The conversationState keys that stay, each with the item that reworks it (the checker, VERDICT-2.8-3 and -5). */
const KEPT_KEYS: Record<string, string> = {
  partnerPicks: "the partners area's rework (1ag point 5): picks become a kind, written to shownListRows",
  shortlistSource: "item 2.L (1aj)",
  askedCall: "a paused call's arguments (ids), carriedRequest.ts (1v.2): held for the desk's ruling on its place",
};

// parse-only: names and calls in source text, for this build check only
// A comment naming a function is not a use of it: block and line comments are left out first.
const code = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, "")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
const word = (n: string) => new RegExp(`(^|[^A-Za-z0-9_$.])${n.replace(/[.$]/g, "\\$&")}(?![A-Za-z0-9_$])`);
const MATCHING = /\bilike\b|\blike\b|\bposition\(|\bsimilarity\(|\blower\(|regexp_replace\(\s*lower|\.toLowerCase\(\)/i;

/** Every server file's text, by path. */
function serverFiles(dir = "server", out = new Map<string, string>()): Map<string, string> {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) serverFiles(p, out);
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.ts$/.test(n)) out.set(p.split("\\").join("/"), readFileSync(p, "utf8"));
  }
  return out;
}

/** An identity column, as code names it: the table's export (`customers.name`) and its SQL name (`"name"`). */
export type IdentityCol = { table: string; tableVar: string; field: string; column: string };

/** The contracts that declare no identity list (rule 7). Pure. */
export function unnamed(contracts: Array<{ name: string; identity?: string[] }>): string[] {
  return contracts.filter((c) => !Array.isArray(c.identity)).map((c) => `contract ${c.name} declares no identity list (the fields that name it; [] says nothing does), so its names would go unchecked`);
}

/** What the files say against the rules. Pure. `keys`: the identity fields' keys, for rule 3's compare in code. */
export function breaks(files: Map<string, string>, ids: IdentityCol[], keys: string[], typeCheck: ((kind: string, field: string, op: string) => boolean) | null, kindsOf: Array<{ kind: string; fields: string[] }>): string[] {
  const out: string[] = [];
  const own = (f: string) => f === RESOLVER;
  for (const [f, raw] of files) {
    if (f in LEFT) continue;
    const t = code(raw);
    // 1. the deleted names and keys
    if (!own(f)) {
      for (const n of DELETED_NAMES) if (word(n).test(t)) out.push(`${f}: names ${n}, deleted by 2.8 (one resolver)`);
      for (const [home, n] of DELETED_IN) if (f === home && word(n).test(t)) out.push(`${f}: still holds ${n}`);
      for (const k of DELETED_KEYS) if (new RegExp(`["'\`]${k.replace(/\./g, "\\.")}["'\`]`).test(t) && /ConversationState|conversationState/.test(t)) out.push(`${f}: names the conversation key "${k}", deleted by 2.8`);
    }
    // 3 and 5. a word match on an identity column
    t.split("\n").forEach((line, i) => {
      if (!MATCHING.test(line)) return;
      for (const c of ids) {
        const named = line.includes(`${c.tableVar}.${c.field}`) || line.includes(`"${c.column}"`) && line.includes(`"${c.table}"`);
        if (named) out.push(`${f}:${i + 1}: matches words on ${c.table}.${c.column}, an identity field${own(f) ? " (resolver.ts compares exactly)" : ""}: ${line.trim().slice(0, 140)}`);
      }
    });
    // 3, in code: a lowercased value compared on a line that reads a field naming a record.
    const keyRe = keys.length ? new RegExp(`\\.(${keys.join("|")})\\b`) : null;
    if (keyRe) t.split("\n").forEach((line, i) => {
      // A line marked `resolver-ok: <why>` (on it, or on the line above) says why it is no record found by a name (a format, our own
      // vocabulary, a place on Google).
      if (/\.toLowerCase\(\)/.test(line) && /===|!==|\.includes\(|\.startsWith\(/.test(line) && keyRe.test(line) && !/resolver-ok: \S/.test(`${raw.split("\n")[i - 1] ?? ""}\n${raw.split("\n")[i] ?? ""}`))
        out.push(`${f}:${i + 1}: compares a name lowercased${own(f) ? " (resolver.ts compares exactly)" : ""}: ${line.trim().slice(0, 140)}`);
    });
    // 4. shownListRows: one writer, one reader
    if (/\bshownListRows\b/.test(t)) {
      const writes = /(insert|update|delete)\(\s*shownListRows\s*\)/.test(t);
    // resolver.ts reads it; shownList.ts writes it and reads it back only through resolver.ts lastShown (copyShown).
      if (writes && f !== PRINTER) out.push(`${f}: writes shownListRows; its one writer is turnPayload.ts addTurnPrinted`);
      if (f !== RESOLVER && /from\(\s*shownListRows\s*\)/.test(t)) out.push(`${f}: reads shownListRows; its one reader is resolver.ts`);
    }
    // 6. conversation keys
    for (const m of t.matchAll(/registerConversationState\(\s*\{\s*key:\s*["'`]([^"'`]+)["'`]/g)) {
      if (!(m[1] in KEPT_KEYS)) out.push(`${f}: registers the conversation key "${m[1]}", which is not in the known list`);
    }
  }
  // 2. contains on an identity field is not a condition the type check accepts
  if (!typeCheck) out.push("queryRecords' conditionFits (the condition type check by the registry's identity mark) is not there");
  else for (const k of kindsOf) for (const fld of k.fields) if (typeCheck(k.kind, fld, "contains")) out.push(`query_records accepts contains on ${k.kind}.${fld}, an identity field`);
  return out;
}

const fails: string[] = [];
const selfTests: string[] = [];
/** One self-test: it passes when the rule does what it says on made-up text. */
function selfTest(rule: string, what: string, passed: boolean): void {
  selfTests.push(`rule ${rule}: ${what}: ${passed ? "pass" : "FAIL"}`);
  if (!passed) fails.push(`self-test (rule ${rule}): ${what}`);
}
// ── Shown to fail where it should, on made-up text ───────────────────────────────────────────────────────
const C: IdentityCol = { table: "customers", tableVar: "customers", field: "name", column: "name" };
const okFiles = new Map([
  [RESOLVER, `export async function resolveRef(b, ref) { return db.select().from(customers).where(eq(customers.name, ref.value)); }`],
  [PRINTER, `export function addTurnPrinted(l) { void db.insert(shownListRows).values(rows); }`],
  ["server/x.ts", `registerConversationState({ key: "partnerPicks", load, forget });\n// closeName was here\nconst y = lower(other.col);`],
]);
const noContains = () => false;
const kinds1 = [{ kind: "contact", fields: ["name"] }];
selfTest("all", "the code as 2.8 leaves it", !(breaks(okFiles, [C], ["name"], noContains, kinds1).length));
const w = (f: string, t: string) => new Map([...okFiles, [f, t]]);
selfTest("1", "a deleted matcher in use", !(!breaks(w("server/y.ts", "import { closeName } from './closeName'; closeName(a, b);"), [C], ["name"], noContains, kinds1).length));
selfTest("1", "resolve.ts's scorer kept", !(!breaks(w("server/resolve.ts", "export function score(q, c) { return 1; }"), [C], ["name"], noContains, kinds1).length));
selfTest("3", "an ilike on an identity column", !(!breaks(w("server/y.ts", "await db.select().from(customers).where(ilike(customers.name, `%${q}%`));"), [C], ["name"], noContains, kinds1).length));
selfTest("3", "a lowercased name compared in code", !(!breaks(w("server/y.ts", "const same = rows.filter((c) => c.name.trim().toLowerCase() === said.toLowerCase());"), [C], ["name"], noContains, kinds1).length));
selfTest("3", "a line that says why it is no record lookup", !(breaks(w("server/y.ts", "const pdf = d.fileName.toLowerCase().endsWith(\".pdf\"); // resolver-ok: a file's type, not a record found by name"), [C], ["fileName"], noContains, kinds1).length));
selfTest("3", "a lowercased compare on an identity column", !(!breaks(w("server/y.ts", "rows.filter((r) => r.name.toLowerCase() === q && customers.name);"), [C], ["name"], noContains, kinds1).length));
selfTest("5", "the resolver matching words", !(!breaks(w(RESOLVER, "db.select().from(customers).where(sql`lower(${customers.name}) = ${q}`);"), [C], ["name"], noContains, kinds1).length));
selfTest("4", "a second writer of shownListRows", !(!breaks(w("server/y.ts", "await db.insert(shownListRows).values(r);"), [C], ["name"], noContains, kinds1).length));
selfTest("4", "a second reader of shownListRows", !(!breaks(w("server/y.ts", "await db.select().from(shownListRows);"), [C], ["name"], noContains, kinds1).length));
selfTest("6", "a deleted conversation key registered", !(!breaks(w("server/y.ts", "registerConversationState({ key: \"seen\", load, forget });"), [C], ["name"], noContains, kinds1).length));
selfTest("2", "contains accepted on an identity field", !(!breaks(okFiles, [C], ["name"], () => true, kinds1).length));
selfTest("2", "a missing condition type check", !(!breaks(okFiles, [C], ["name"], null, kinds1).length));
selfTest("7", "a contract with its identity list", !(unnamed([{ name: "contact", identity: ["name", "email"] }]).length));
selfTest("7", "a contract with no identity list", !(!unnamed([{ name: "contact" }]).length));
selfTest("7", "a contract that says nothing names it", !(unnamed([{ name: "round", identity: [] }]).length));

console.log(`self-tests (${selfTests.length}):\n${selfTests.map((t) => `  ${t}`).join("\n")}`);

// ── This tree ───────────────────────────────────────────────────────────────────────────────────────────
const { allContracts } = await import("../server/entities/registry");
const schema = await import("../drizzle/schema") as Record<string, unknown>;
const varOf = new Map<unknown, string>(Object.entries(schema).map(([k, v]) => [v, k]));
const ids: IdentityCol[] = [];
const kindsOf: Array<{ kind: string; fields: string[] }> = [];
const contracts = await allContracts();
fails.push(...unnamed(contracts as unknown as Array<{ name: string; identity?: string[] }>));
for (const c of contracts) {
  const cols = getTableColumns(c.table as never) as Record<string, { name: string }>;
  const fields = ((c as unknown as { identity?: string[] }).identity) ?? [];
  const facts = (c as unknown as { facts?: Record<string, { key?: string }> }).facts ?? {};
  const named: string[] = [];
  for (const fld of new Set(fields)) {
    const key = facts[fld]?.key ?? fld;
    const col = cols[key];
    if (!col) continue;
    ids.push({ table: getTableName(c.table as never), tableVar: varOf.get(c.table) ?? getTableName(c.table as never), field: key, column: col.name });
    named.push(fld);
  }
  kindsOf.push({ kind: c.name, fields: named });
}
const qr = await import("../server/records/queryRecords") as { conditionFits?: (contract: { identity?: string[] }, field: string, op: string) => boolean };
const byName = new Map(contracts.map((c) => [c.name, c as unknown as { identity?: string[] }] as const));
const typeCheck = qr.conditionFits ? (kind: string, field: string, op: string) => qr.conditionFits!(byName.get(kind) ?? {}, field, op) : null;
const keys = Array.from(new Set(ids.map((c) => c.field)));
fails.push(...breaks(serverFiles(), ids, keys, typeCheck, kindsOf));

if (fails.length) { console.error(`check-one-resolver-1103: FAIL (${fails.length})\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log(`check-one-resolver-1103: pass (no name matching outside resolver.ts; ${ids.length} identity columns read from the registry; shownListRows has one writer and one reader)`);
process.exit(0);
