// A VALUE LIVES IN ITS TYPED COLUMN ONLY (the owner, 10-21: "the fix is to remove them so the typed column is the only place a
// value lives"). Fails the build when a table of drizzle/schema.ts holds a text column beside a typed column of the same base
// name (X beside XValue, XOn, XAt or XMonthly) that is neither:
//   DIFFERENT: a different fact, by the audit of 10-21 (a step's name and its day, a quote and when it was said), kept; or
//   PENDING:   a second copy of the typed value the audit named, still to be removed; each one is said on every build, and the
//              list only shrinks (a copy removed comes off it; nothing is ever added to it).
// So a new text copy of a typed value can never be added again. Reads schema.ts names only. Runs in `pnpm build`.
import { readFileSync } from "node:fs";

/** A different fact from its typed neighbour, by the audit (each with why): kept. */
const DIFFERENT = {
  // HIS WORDS FOR A DATE BESIDE THE DAY HE SAID IT (0182, the owner 10-28): the words ("next June") and the day they were said on are
  // two facts; the date itself is the typed day and its precision, never read from the words.
  "tasks.dueDaySaid": "his words for the due day as said, not the day they were said on",
  "searches.moveInBySaid": "his words for the move-in day as said, not the day they were said on",
  "deals.clientNeedsBySaid": "his words for the needed-by day as said, not the day they were said on",
  // A deal term as written beside its figure: the words carry conditions the figure has not ("45 day close, subject to
  // financing"); <term>Plain marks when the words are the figure alone (dealTerms.ts roundOf; generate.ts flags the extras).
  "dealTerms.premises": "the term as written, with conditions beyond the figure",
  "dealTerms.term": "the term as written, with conditions beyond the figure",
  "dealTerms.optionPeriod": "the term as written, with conditions beyond the figure",
  "dealTerms.baseRate": "the term as written, with conditions beyond the figure",
  "dealTerms.operatingExpenses": "the term as written, with conditions beyond the figure",
  "dealTerms.securityDeposit": "the term as written, with conditions beyond the figure",
  "dealTerms.optionRate": "the term as written, with conditions beyond the figure",
  "dealTerms.rentalCommencement": "the term as written, with conditions beyond the figure",
  "dealTerms.deliveryOfPremises": "the term as written, with conditions beyond the figure",
  "dealTerms.commissions": "the term as written, with conditions beyond the figure",
  "dealTerms.freeRent": "the term as written, with conditions beyond the figure",
  "dealTerms.tiAllowance": "the term as written, with conditions beyond the figure",
  "dealTerms.annualIncrease": "the term as written, with conditions beyond the figure",
  "dealTerms.purchasePrice": "the term as written, with conditions beyond the figure",
  "dealTerms.inspectionDays": "the term as written, with conditions beyond the figure",
  "dealTerms.titleAndSurvey": "the term as written, with conditions beyond the figure",
  "dealTerms.closingCost": "the term as written, with conditions beyond the figure",
  "dealTerms.earnestMoney": "the term as written, with conditions beyond the figure",
  "dealTerms.earnestMoneyIncreased": "the term as written, with conditions beyond the figure",
  "dealTerms.closingDays": "the term as written, with conditions beyond the figure",
  "dealTerms.exclusivityDays": "the term as written, with conditions beyond the figure",
  "dealTerms.commission": "the term as written, with conditions beyond the figure",
  "dealTerms.offerExpires": "the term as written, with conditions beyond the figure",
  "tasks.recurrenceEnds": "the mode (never, after, on), not the day; recurrenceEndsOn is the day when the mode is on",
  "leaseRecordTerms.stepFrom": "the lease's own wording of when a step starts, required and the step's identity for replaces; stepFromOn only when a day is stated",
  "deals.statusSaid": "his words for the deal's status; statusSaidAt is when he said them",
  "repairs.ownerApproval": "approved or declined; ownerApprovalAt is when it was recorded",
  "leasingProspects.nextStep": "the next step in his words; nextStepOn is its day",
  "leasingProspects.releasedNextStep": "the next step before another prospect signed, in words; releasedNextStepOn is its day",
  "leadRecords.nextStep": "the next step in his words (it becomes a task title); nextStepOn is its day",
  "leadSteps.step": "the step's name (new, first_call, meeting...); stepOn is when it was taken",
  "exchangeItems.back": "what came back, in his words; backOn and backAt are when",
  "ourCommissionRecords.said": "his fee and split as he said it (no typed percent or split yet); saidAt is when",
};
/** A second copy of a typed value, named by the audit, to be removed (the tenancies' three went in 0084, the last five in 0085). */
const PENDING = {};

const schema = readFileSync("drizzle/schema.ts", "utf8");
const TEXT = new Set(["text", "varchar"]);
const TYPED = new Set(["integer", "numeric", "doublePrecision", "real", "bigint", "date", "timestamp", "ts", "boolean", "serial"]);
const SUFFIXES = ["Value", "On", "At", "Monthly"];
const found = [];
// parse-only: our own schema file's table blocks and column lines
for (const t of schema.matchAll(/export const (\w+) = pgTable\("\w+", \{([\s\S]*?)\n\}/g)) {
  const [, table, body] = t;
  const cols = new Map();
  for (const c of body.matchAll(/^\s+(\w+): (\w+)\(/gm)) cols.set(c[1], c[2]); // parse-only: our own schema's column lines
  for (const [name, kind] of cols) {
    if (!TEXT.has(kind)) continue;
    const twins = SUFFIXES.map((s) => name + s).filter((n) => TYPED.has(cols.get(n)));
    if (twins.length) found.push({ key: `${table}.${name}`, twins });
  }
}
const fails = found.filter((f) => !(f.key in DIFFERENT) && !(f.key in PENDING));
const gone = Object.keys(PENDING).filter((k) => !found.some((f) => f.key === k));
if (gone.length) fails.push(...gone.map((k) => ({ key: k, twins: [], gone: true })));
if (fails.length) {
  console.error(`typed twins: FAIL\n${fails.map((f) => (f.gone ? `${f.key}: removed from the schema; take it off PENDING in scripts/check-typed-twins.mjs` : `${f.key} beside ${f.twins.join(", ")}: a text copy of a typed value. Keep the value in the typed column only; or, if it is a different fact, add it to DIFFERENT with why.`)).join("\n")}`);
  process.exit(1);
}
const pending = Object.keys(PENDING);
console.log(`typed twins: PASS (${found.length - pending.length} kept as different facts; ${pending.length} copies still to remove${pending.length ? `: ${pending.join(", ")}` : ""})`);
