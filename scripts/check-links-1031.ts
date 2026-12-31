/**
 * CODE SETS THE LINKS, A NAMED COMPANY OWNS ITS SEARCH, NO FIGURE HE DID NOT GIVE IS KEPT (BUILD-1031 rule 1C, W1, W7; a user's test
 * 10-29: tasks made while working on a client's search were stored on nothing; a company named as the client was saved as its person; a
 * door count of 1 was kept from neither his words nor a read). A build check ($0, no database, no model): fails with what it found.
 *  - the turn keeps the client searches it changed or read by #id, and a task it makes takes the one search and its client;
 *  - a named company is the client, kept as a company (0200), its people tied by role, the answer saying whose from what was kept;
 *  - an update's figure is kept only when named in stated or shown by a read of the turn; his words are the said of every line of his change.
 * Not covered: the writes (scripts/proof-w7-1031.ts and the Lanternquay replay run them on laptop copies).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const has = (file: string, ...bits: string[]) => { const s = read(file); for (const b of bits) if (s.indexOf(b) < 0) fails.push(`${file}: missing ${JSON.stringify(b.slice(0, 90))}`); };
has("server/_core/turnPayload.ts", "export function noteSearchWorked(id: number): void", "export function searchesWorkedThisTurn(): number[]");
has("server/records/change.ts", 'if (kind.kind === "client_search") (await import("../_core/turnPayload")).noteSearchWorked(', "const held = figuresNotGiven(kind, patch, (args.patch as Patch | undefined)?.stated);", "function figuresNotGiven(", "(await import(\"../attachedTurn\")).hisWordsOf(said));");
has("server/records/queryTool.ts", 'if (kind.kind === "client_search") (await import("../_core/turnPayload")).noteSearchWorked(id);');
has("server/entities/horizontal/taskOps.ts", 'const worked = (await import("../../_core/turnPayload")).searchesWorkedThisTurn();', "worked.length === 1", "searchId: onSearch?.id ?? null", "...(onSearch ? { searchId: onSearch.id } : {})", "if (!forWho && onSearch?.clientContactId)");
has("server/verticals/realestate/index.ts", "searchOfTask: async (businessId, searchId) => {");
has("server/verticals/realestate/entities/searchOps.ts", "async function companyOf(", "async function tieReps(", "const people = await peopleOf(businessId, withPerson, said_);\n    const co = await companyOf(businessId, company, said_);", "`Search saved for ${o.name} (client)", "...(who ? [ownerLine(who), madeLine(who)] : []),");
has("server/entities/store.ts", "const words = set?.words ? { said: set.words, reason: ctx.said ?? null } : {};");
has("drizzle/schema.ts", 'kind: varchar("kind", { length: 16 }),');
// Who is the main one in a role is his to say (rule 4, the desk's ruling 10-30): never made so by the screen's default or by code for the first holder.
has("drizzle/migrations/0203_party_primary_unknown.sql", 'ALTER TABLE "dealParties" ALTER COLUMN "isPrimary" DROP NOT NULL;');
has("server/verticals/realestate/entities/dealOps.ts", 'let primary: boolean | null = typeof patch.isPrimary === "boolean" ? patch.isPrimary : null;');
for (const [f, bad] of [["server/verticals/realestate/router.ts", "isPrimary: input.isPrimary ?? true"], ["server/verticals/realestate/deals.ts", "isPrimary: input.isPrimary ?? false"], ["server/verticals/realestate/entities/leadOps.ts", "isPrimary: !prospect"]] as const) {
  if (read(f).indexOf(bad) >= 0) fails.push(`${f}: still sets who is the main one by itself (${bad})`);
}
has("drizzle/migrations/0200_contact_kind.sql", 'ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "kind" varchar(16);');
// A reads-only turn carries the link of a read that found one record, never the links of a read of many (BUILD-1031 W3, turn 15).
const { checkWorkedAnswer } = await import("../server/oneLayer");
const shelf = { tool: "query_records", read: true, text: "Open survey: https://x.test/d/1\nOpen letter: https://x.test/d/2" };
const one = { tool: "query_records", read: true, text: "Open survey: https://x.test/d/3" };
const got = checkWorkedAnswer({ answer: "Here it is.", steps: [shelf, one] as never }).under;
if (got.length !== 1 || got[0].indexOf("https://x.test/d/3") < 0) fails.push(`a reads-only turn carried ${JSON.stringify(got)}; only the one-record read's link belongs under the answer`);
if (fails.length) { console.error(`check-links-1031: FAIL\n- ${fails.join("\n- ")}`); process.exit(1); }
console.log("check-links-1031: ok (tasks take the turn's one search; a named company owns its search; figures are his or read; his words on every line)");
