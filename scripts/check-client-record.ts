/**
 * A DEAL'S CLIENT IS ITS CLIENT RECORD, THE COMPANY WHEN THERE IS ONE (L155, the owner 10-25, P0 never-mix: "Fill my LOI for Thistle Legal"
 * printed "proposal to lease by Maya Lin"; the button said "Fill the LOI for Maya Lin"). A build check ($0, no database, no model):
 *  1. one rule decides a deal's client (deals.ts clientRecordOf): the client of the deal (documentRecords.ts clientOfDeal) when it is a
 *     company, else the one company party, else the company the client person is tied to;
 *  2. the letter's client line, every button's deal name and a letter's name read it; a message's button still names its person;
 *  3. a deal opened for a person "of" a company takes the company (clientCompany): found or added, the person tied, the company the client;
 *  4. a client line Claude passes is never taken silently: it is said back with how to change the record (linesOfRecords);
 *  5. old deals: the repair class client_company, and the integrity check's rule.
 * Not covered: a person client whose company is on no record (listed by the repair; his word names it); the deal card's party list.
 */
import { readFileSync } from "node:fs";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const deals = src("server/verticals/realestate/deals.ts"), gen = src("server/verticals/realestate/generate.ts"), re = src("server/verticals/realestate/index.ts");
const ops = src("server/verticals/realestate/entities/dealOps.ts"), loi = src("server/verticals/realestate/loiWork.ts"), rep = src("scripts/rc1/repairs.ts"), integ = src("scripts/integrity-check.ts");
if (deals.indexOf("export async function clientRecordOf(") < 0 || deals.indexOf("const onDeal = chosen != null && companies.has(chosen) ? chosen : companyIds.length === 1 ? companyIds[0] : null;") < 0) fails.push("1: no one rule for a deal's client record, company first (the client by documentRecords.ts clientOfDeal, else the one company)");
if (gen.indexOf("$clientName: clientRecord?.isCompany ? clientRecord.name : clientRole ? nameOf(clientRole) : undefined,") < 0) fails.push("2: the letter's client line does not read the client record");
if (re.indexOf("if (!person) { const rec = await deals.clientRecordOf(businessId, d as never); if (rec?.name) return rec.name; }") < 0) fails.push("2: a button's deal name does not read the client record");
if (ops.indexOf("clientCompany: z.string().trim().min(1).max(200).optional()") < 0 || ops.indexOf("if (company?.isCompany && company.contactId !== client.id) {") < 0) fails.push("3: a deal opened for a person of a company does not take the company as its client");
// No client line is passed by Claude (plan 11-03, item 2.5: no lines on any form): the client line is the client record's (2 above).
if (gen.indexOf("input.lines") >= 0 || gen.indexOf("linesOfRecords") >= 0 || loi.indexOf("linesOfRecords") >= 0) fails.push("4: a fill still takes a client line Claude passes (deleted in 2.5)");
if (rep.indexOf('"client_company"') < 0 || integ.indexOf("whose client is a person tied to a company that is not on the deal (L155)") < 0) fails.push("5: old deals are not repaired, or the integrity check has no rule for them");
// L153: a letter made before its deal changed is said out of date on its card; its status stays ready (its link opens).
{
  const doc = src("server/entities/horizontal/document.ts"), mig = src("drizzle/migrations/0179_letter_out_of_date.sql");
  if (doc.indexOf("outOfDateAt: fact.datetime({ label: \"out of date since\"") < 0 || mig.indexOf('ADD COLUMN IF NOT EXISTS "outOfDateAt"') < 0) fails.push("L153: a letter has no out-of-date mark");
  if (loi.indexOf("export async function markLettersOutOfDate(") < 0 || loi.indexOf("{ outOfDateAt: new Date().toISOString() }") < 0) fails.push("L153: no one writer of the out-of-date mark");
  if ((ops.match(/markLettersOutOfDate\(businessId, (roundDealId|d\.id)/g) ?? []).length < 2) fails.push("L153: a round recorded, or a deal's facts changed, does not mark its letters out of date");
  if (doc.indexOf('"superseded"] as const;') < 0) fails.push("L153: the document's statuses changed (a status other than ready closes its link)");
}
// ONE PRIMARY PER ROLE (the release lane 10-25): a company client is primary, its own person stays on as its contact, not primary: the
// open, the repair (client_company demotes; client_one_primary mends the double rows), follow-ups by the client record, the integrity rule.
{
  const fu = src("server/verticals/realestate/followUpRules.ts");
  if (ops.indexOf("{ isPrimary: false, forContactId: company.contactId }, { said: ctx.reason, op: \"contact_of_company\" }") < 0) fails.push("one primary: a deal opened for a company leaves its person primary too");
  if (rep.indexOf('"client_one_primary"') < 0 || rep.indexOf("SET \"isPrimary\" = false WHERE p.\"businessId\" = $1 AND p.\"dealId\" = $2 AND p.\"contactId\" = $3") < 0) fails.push("one primary: the repair leaves two primary clients, or the double rows are not mended");
  if (fu.indexOf("if (rec?.isCompany) return { client: rec.name, contactId: rec.personId ?? rec.contactId") < 0) fails.push("one primary: follow-ups join every client party instead of the client record");
  if (integ.indexOf("a deal with two primary clients, a company and its own person") < 0) fails.push("one primary: the integrity check has no rule for it");
}
if (fails.length) { console.error(`check-client-record: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-client-record: a deal's client is its client record, the company when there is one, on letters, buttons and opens; a passed client line is said back");
