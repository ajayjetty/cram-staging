/**
 * ROLES ON EACH RELATIONSHIP (the owner's go 10-27, roles-1027), KEPT IN THE BUILD. A build check ($0, no database, no model): fails with
 * what it found.
 *  1 a company's person on its deal is on it for the company (dealParties.forContactId, 0181, backfilled and repaired by party_for_company);
 *    every writer of that row passes it; a count leaves them out and says how many; every list shows them.
 *  2 one view, answers.v_contact_roles: every role a contact holds (deal, building now and before, tenancy, company), in the schema sheet.
 *  3 investor is a typed role on a deal, on the web's picker too; tags stay as they are.
 *  4 a building's owner is never replaced unasked: op owner asks first; on his yes the earlier owner is kept, ended (propertyOwners); the
 *    generated update cannot set an owner.
 * Not covered: which calls Claude makes (the model's choice is not proved here).
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (p: string) => readFileSync(p, "utf8");
const mig = src("drizzle/migrations/0181_roles_on_relationships.sql");
const ops = src("server/verticals/realestate/entities/dealOps.ts");
const door = src("server/verticals/realestate/entities/dealDoor.ts");
const qr = src("server/records/queryRecords.ts");
const props = src("server/verticals/realestate/entities/propertyOps.ts");
const prop = src("server/verticals/realestate/entities/property.ts");
const moves = src("server/verticals/realestate/contactMoves.ts");
const sheet = src("server/verticals/realestate/answersSheet.ts");
const rep = src("scripts/rc1/repairs.ts");
// 1
if (mig.indexOf('ADD COLUMN IF NOT EXISTS "forContactId" integer REFERENCES "customers"("id")') < 0 || mig.indexOf('UPDATE "dealParties" p SET "forContactId"') < 0) fails.push("1: no forContactId, or no backfill");
if (/DELETE\s+FROM|DROP\s+(TABLE|COLUMN)/i.test(mig)) fails.push("1: the migration deletes or drops"); // parse-only: our own migration's text
if (ops.indexOf("await putOn(businessId, d.dealId, p.id, d.role, false, undefined, opts.said, companyId)") < 0 || ops.indexOf("{ isPrimary: false, forContactId: company.contactId }") < 0) fails.push("1: a writer of a company's person on its deal leaves forContactId empty");
if (door.indexOf('hide: [{ fact: "forContactId", set: true }], unless: ["forContactId"]') < 0 || door.indexOf("countsOnly: true") < 0) fails.push("1: a count of people on deals counts a company's contact as a second holder");
if (qr.indexOf("(agg || !h.countsOnly)") < 0 || qr.indexOf("leftOut: { records: leftOut, said: h!.said }") < 0) fails.push("1: a counts-only rule hides rows from a list, or leaves them out of a count unsaid");
if (moves.indexOf("forContactId: [dropId]") < 0) fails.push("1: a merge leaves a deal party on the deal for the dropped contact");
if (rep.indexOf('"client_one_primary", "party_for_company", "form_replaced"] as const;') < 0) fails.push("1: the repair pass does not mark a company's person after it demotes them");
// 2
if (mig.indexOf("CREATE OR REPLACE VIEW answers.v_contact_roles AS") < 0 || mig.indexOf("ALTER VIEW answers.v_contact_roles OWNER TO cram_answers") < 0 || mig.indexOf("GRANT SELECT ON answers.v_contact_roles TO cram_reader") < 0) fails.push("2: no v_contact_roles, or not behind the account wall");
if (mig.indexOf(`CASE WHEN p."forContactId" IS NULL THEN p."role" ELSE 'contact' END`) < 0) fails.push("2: the view counts a company's contact in the company's role");
if (sheet.indexOf('view: "v_contact_roles"') < 0 || sheet.indexOf("CONTACT_ROLES_SHEET];") < 0) fails.push("2: the view is not in the schema sheet");
// 3
if (src("server/verticals/realestate/entities/vocabularies.ts").indexOf('"city", "investor", "other",') < 0 || src("client/src/shell/dealPanel.tsx").indexOf('"city", "investor", "other"] as const;') < 0) fails.push("3: investor is no typed deal role, or the web's picker lacks it");
// 4
if (props.indexOf("if (patch.replaceConfirmed === true) return;") < 0 || props.indexOf("askBeforeReplacing(buildings, owner, patch, contacts);") < 0 || props.indexOf("askBeforeReplacing(buildings, { id: 0, name: String(patch.owner) }, patch, contacts);") < 0) fails.push("4: a building's owner is replaced without asking");
if (props.indexOf("await ownersHistory(businessId, x.id, was, o.id, ctx.reason);") < 0 || props.indexOf("{ endedAt: now }") < 0) fails.push("4: the earlier owner is not kept, ended");
if (prop.indexOf("ownerContactId: \"the owner is set by op owner") < 0) fails.push("4: the building's generated update can set its owner unasked");
if (fails.length) { console.error(`check-roles-1027: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-roles-1027: a company's person on its deal is its contact, counted once; one view of every role; investor typed; a building's owner replaced only on his yes, the earlier one kept");
