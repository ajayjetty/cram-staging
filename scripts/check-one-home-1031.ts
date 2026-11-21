/**
 * ONE HOME PER FACT (BUILD-1031 RULE 5): the registry names exactly one store for each fact. This check reads the contracts in process
 * and finds every fact kept on two kinds about a common record (the same fact name on two contracts that both point, by a reference, at
 * one record kind: a contact's role on contact_tie and on deal_party). Such a pair passes only when the registry says which is the
 * home: one of the two facts declares `copyOf: "<kind>.<fact>"` naming the other (a reading kept as it was read, a document's printed
 * value, a generated read), or the pair is two different facts sharing a name and one side says so with `ownOf: "<why it is its own>"`
 * (listed apart with its reason, like a rule4-ok mark). Every other pair is a fact in two stores and is counted.
 * The count may not grow past scripts/checks-1031-baseline.json and must reach 0 before a release; each pair is listed (SHOW=1).
 * A name match finds candidates: a pair that is two different facts sharing a name is answered by naming the copy, or by renaming.
 *   npx tsx scripts/check-one-home-1031.ts
 */
import { readFileSync } from "node:fs";

const { allContracts } = await import("../server/entities/registry");
const contracts = await allContracts();
// every record has these, each about its own row: not a fact of the trade kept twice
const OWN = new Set(["id", "name", "label", "kind", "status", "title", "notes", "type", "createdAt", "updatedAt", "businessId", "removedAt", "said", "reason", "position", "description", "extras", "source"]);
type F = { kind?: string; to?: string; copyOf?: string; ownOf?: string };
const byName = new Map<string, Array<{ c: string; refs: string[]; copyOf: string | null; ownOf: string | null }>>();
for (const c of contracts) {
  const facts = (c as unknown as { facts: Record<string, F> }).facts;
  const refs = Object.values(facts).filter((f) => f.kind === "ref" && f.to).map((f) => String(f.to));
  for (const [k, f] of Object.entries(facts)) {
    if (OWN.has(k) || f.kind === "ref") continue;
    (byName.get(k) ?? byName.set(k, []).get(k)!).push({ c: c.name, refs, copyOf: f.copyOf ?? null, ownOf: f.ownOf ?? null });
  }
}
const twice: string[] = []; const own: string[] = []; let declared = 0;
for (const [k, list] of [...byName].sort()) {
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const common = [...new Set(a.refs.filter((r) => b.refs.includes(r)))];
    if (!common.length) continue;
    if (a.copyOf === `${b.c}.${k}` || b.copyOf === `${a.c}.${k}` || (a.copyOf && b.copyOf && a.copyOf === b.copyOf)) { declared++; continue; }
    // TWO FACTS THAT SHARE A NAME (a contact's own address and a building's): one side says why it is its record's own (ownOf), listed apart
    if (a.ownOf || b.ownOf) { own.push(`${k}: ${a.c} and ${b.c}: ${(a.ownOf ?? b.ownOf)!.slice(0, 100)}`); continue; }
    twice.push(`${k}: ${a.c} and ${b.c} (both about ${common.join("/")})`);
  }
}
const base = (JSON.parse(readFileSync("scripts/checks-1031-baseline.json", "utf8")) as Record<string, number>)["one-home.two-stores"] ?? 0;
console.log(`one-home: ${twice.length} fact(s) kept in two stores with no home named (baseline ${base}; 0 before a release); ${declared} pair(s) with a home named; ${own.length} pair(s) marked ownOf (listed, not counted)`);
if (process.env.SHOW) for (const x of own) console.log(`  ownOf  ${x}`);
if (process.env.SHOW) for (const x of twice) console.log(`  ${x}`);
process.exit(twice.length > base ? 1 : 0);
