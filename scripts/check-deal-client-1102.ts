/**
 * THE CLIENT OF A DEAL HAS ONE RULE (the desk 11-02, from the release gate's K7-2: a deal with three tenants gave a task whichever one a read
 * found first). documentRecords.ts clientOfDeal is the one reader: its client search's client, else its one primary party in the client's
 * role, else its one party in that role, else none. A build check over our own source ($0, no database, no model):
 *   1. no other code picks one party of a role, any role (the desk 11-02: partyOfDeal, its one primary, else its only one, else none): a
 *      statement that reads a party's role and takes one of what it found (.limit(1), [0], .find() fails, unless its line says why it is no
 *      pick (party-pick-ok: <why>);
 *   2. the readers that name one client call the rule (documentRecords, the task's deal links, the client summary, a document's values,
 *      the documents list, a follow-up's person, the client record).
 * A miss fails the build.
 */
// parse-only: this check reads our own source files for the code it counts; it never decides what runs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const fails: string[] = [];
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".ts") && !p.endsWith(".test.ts")) files.push(p); } };
walk(fileURLToPath(new URL("../server", import.meta.url)));
const rel = (f: string) => f.split("/server/")[1];
const comment = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);

// 1. One party of the client's role picked anywhere else.
// A deal's party read by its role, any role (the desk 11-02: the client's, a listing's other side, a role one holder holds); a chat message's
// role ("user", "assistant", "system") is no party.
const ROLE = /\bCLIENT_ROLE\b|\bclientRole\b|\bLISTING_ROLES\b|\bONE_HOLDER_ROLES\b|dealParties\.role|\.role\s*===?(?!=)(?!\s*["'](user|assistant|system|tool)["'])/;
// A lookup of a party named by its contact's #id (or of a record by its own #id) picks no one: what it finds is the one named.
const BY_ID = /(contactId|\.id)\)?\s*===|===\s*[\w.!]*(contactId|\.id)\b|eq\(dealParties\.contactId/;
const PICK = /\.limit\(1\)|\[0\]|\.find\(/;
let picks = 0;
for (const f of files) {
  if (f.endsWith("verticals/realestate/documentRecords.ts")) continue;
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((l, i) => {
    if (comment(l) || !ROLE.test(l)) return;
    // The statement the role is read in: this line and the next two (a pick made of what it read).
    const window = [l, ...lines.slice(i + 1, i + 3).map((x) => (comment(x) ? "" : x))];
    for (const [k, w] of window.entries()) {
      if (!PICK.test(w) || BY_ID.test(w) || /party-pick-ok:/.test(w)) continue;
      picks += 1;
      fails.push(`${rel(f)}:${i + 1 + k}: picks one party of a role outside the one rule (documentRecords.ts clientOfDeal, partyOfDeal, onePartyIn)`);
    }
  });
}

// 2. The readers that name one client call the rule.
const at = (name: string) => readFileSync(fileURLToPath(new URL(`../server/${name}`, import.meta.url)), "utf8");
const MUST: Array<[string, string]> = [
  ["verticals/realestate/documentRecords.ts", "contactId = (await clientOfDeal(businessId, dealId)).contactId"],
  ["verticals/realestate/documentRecords.ts", "searchId = await searchOfDeal(businessId, dealId)"],
  ["verticals/realestate/index.ts", "(await clientOfDeal(businessId, dealId)).contactId"],
  // The client summary names each deal's client by its client record (plan 11-03, 2.3b), which reads the one rule (deals.ts clientRecordOf).
  ["verticals/realestate/clientSummary.ts", "clientRecordOf(businessId, { id: o.id, kind: o.kind })"],
  ["verticals/realestate/documentValues.ts", "clientOfDeal(businessId, from.dealId)"],
  ["verticals/realestate/entities/documentViews.ts", "theClient(businessId, id)"],
  ["verticals/realestate/followUpRules.ts", "clientOfDeal(businessId, deal.id)"],
  ["verticals/realestate/deals.ts", "clientOfDeal(businessId, deal.id)"],
  ["verticals/realestate/entities/dealShowingOps.ts", "rules.partyOfDeal(businessId, d.id,"],
  ["verticals/realestate/teamHolders.ts", "rules.onePartyIn(list.filter((p) => p.role === other))"],
  ["verticals/realestate/generate.ts", "const one = onePartyIn(parties.filter((p) => p.role === role)"],
  ["verticals/realestate/deals.ts", "throw new OneHolderError(input.role, held.map((h) => h.contactId), input.dealId);"],
];
for (const [f, needle] of MUST) if (at(f).indexOf(needle) < 0) fails.push(`${f}: does not read the client by the one rule (${needle})`);

console.log(`deal-client: other picks ${picks}; ${MUST.length} readers on the one rule; ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
