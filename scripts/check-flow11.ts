/**
 * FLOW 11 (10-23), THE FREE CHECK IN THE BUILD: each of the five bugs of the owner's run is a rule with one place, and this holds each
 * place and every path to it. No database, no model. Exit 1 on any failure, its line named.
 *  1. A client's needs: every path that saves them (the search's ops, the client talk, the deal's update) goes through dealClientNeeds.ts.
 *  2. A won deal: closeDeal marks its space (spaceGone.ts spaceTakenBySigning), markSpaceGone flags every deal on the space by the one
 *     space rule (dealsOnSpace), the flag has its undo, and the lease's start is a typed fact of both deal contracts and the close's form.
 *  3. A booking: the one writer (appointmentBook.ts createAppointmentRecord) is the only create and links by dealOfBooking; every deal
 *     contract reads its next step (dealNextStep.ts) and query_records' default read carries the reads.
 *  4. A round's party: roundParty for every kind; the names by party; the round contract reads its party.
 *  5. One name, no email: the save records mayBeSameAs by matchPerson; the ask is samePersonAsk; the contact contract keeps both facts.
 *   env -u DATABASE_URL npx tsx scripts/check-flow11.ts
 */
import { readFileSync } from "node:fs";

const fails: string[] = [];
const ok = (cond: boolean, line: string) => { if (!cond) fails.push(line); };
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const bodyOf = (text: string, head: string): string => { const i = text.indexOf(head); if (i < 0) return ""; const j = text.indexOf("\n}\n", i); return text.slice(i, j < 0 ? undefined : j); };

// 1
const searchOps = src("server/verticals/realestate/entities/searchOps.ts");
ok(bodyOf(searchOps, "async function openSearch").includes("needsOnDeal("), "1: the search's op open does not keep the needs on its deal (needsOnDeal)");
ok(bodyOf(searchOps, "async function addNeeds").includes("needsOnDeal("), "1: the search's op add does not keep the needs on its deal (needsOnDeal)");
ok(bodyOf(searchOps, "async function needsOnDeal").includes("keepClientNeeds("), "1: needsOnDeal does not write through keepClientNeeds");
// The cap on yearly increases is a deal term on one path, save_round (the desk's ruling 5, 11-02): the search's form takes none.
ok(!searchOps.includes("clientIncreaseCap: INCREASE_CAP_FORM") && src("server/verticals/realestate/capabilities/roundTools.ts").includes("increaseCap: z.array("), "1: the cap on yearly increases is not save_round's alone");
ok(bodyOf(src("server/verticals/realestate/entities/clientTalkOps.ts"), "async function recordTalk").includes("keepClientNeeds("), "1: the client talk does not write through keepClientNeeds");
ok(bodyOf(src("server/verticals/realestate/entities/dealOps.ts"), "async function correct").includes("clientNeedsLines("), "1: the deal's update does not say the needs' risk (clientNeedsLines)");

// 2
const dealOps = src("server/verticals/realestate/entities/dealOps.ts");
ok(bodyOf(dealOps, "async function closeDeal").includes("spaceTakenBySigning("), "2: closeDeal does not mark the won deal's space");
ok(bodyOf(dealOps, "async function closeDeal").includes("leaseStartsOn"), "2: closeDeal does not write the typed lease start");
ok(/registerDomainUndo\(c\.changeKind, \[[^\]]*"space_gone"[^\]]*\]/.test(dealOps), "2: a deal's space flag (op space_gone) has no undo"); // parse-only: our own source text
const spaceGone = src("server/verticals/realestate/spaceGone.ts");
ok(bodyOf(spaceGone, "export async function markSpaceGone").includes("dealsOnSpace("), "2: markSpaceGone does not find the deals by the one space rule");
const { DEAL } = await import("../server/verticals/realestate/entities/deal");
const { LISTING } = await import("../server/verticals/realestate/entities/listing");
for (const c of [DEAL, LISTING] as unknown as Array<{ name: string; facts: Record<string, unknown>; reads?: Record<string, unknown> }>) {
  ok(!!c.facts.leaseStartsOn, `2: the ${c.name} contract has no typed lease start`);
  ok(!!c.reads?.nextStep && !!c.reads?.nextStepAt, `3: the ${c.name} contract does not read its next step`);
}

// 3
const book = src("server/appointmentBook.ts");
ok(bodyOf(book, "export async function createAppointmentRecord").includes("dealOfBooking("), "3: the one booking writer does not link the deal");
ok(!src("server/entities/horizontal/appointmentOps.ts").includes("async function dealOfBooking"), "3: the chat's booking op keeps a link rule of its own");
for (const f of ["server/routers/appointments.ts", "server/twilio.ts", "server/verticals/realestate/entities/leasingOps.ts", "server/verticals/realestate/entities/dealShowingOps.ts", "server/entities/horizontal/appointmentOps.ts"]) {
  ok(!src(f).includes("APPOINTMENT_STORE.create("), `3: ${f} makes a booking past the one writer`);
}
ok(src("server/records/queryRecords.ts").includes("...readsOf()"), "3: query_records' default read leaves out the values read by id (the next step)");

// 4
const { ROUND_PARTY, roundParty, DEAL_KINDS } = await import("../server/verticals/realestate/entities/vocabularies");
for (const k of DEAL_KINDS) ok(!!ROUND_PARTY[k] && ROUND_PARTY[k].us !== ROUND_PARTY[k].them, `4: the kind ${k} has no two parties`);
ok(roundParty("tenant_rep", "us") === "tenant" && roundParty("tenant_rep", "them") === "landlord", "4: on a tenant rep deal our round is not the tenant's");
const { roundNames } = await import("../server/verticals/realestate/dealTerms");
const names = roundNames("tenant_rep", [{ id: 1, authoredBy: "us" }, { id: 2, authoredBy: "them" }]);
ok(names.get(1) === "Tenant's opening offer" && names.get(2) === "Landlord's counter", `4: the rounds are not named by party (${JSON.stringify(Array.from(names.values()))})`);
const { TERMS_ROUND } = await import("../server/verticals/realestate/entities/termsRound");
ok(!!(TERMS_ROUND as unknown as { reads?: Record<string, unknown> }).reads?.party, "4: a round does not read its party");

// 5
const save = src("server/verticals/realestate/uploadV2/save.ts");
ok(save.includes("mayBeSameAs: maybeIds.get(") && save.includes("matchPerson(madeRows"), "5: the save does not record the rule's question typed (mayBeSameAs by matchPerson)");
ok(src("server/personMatch.ts").includes("export async function samePersonAsk"), "5: the ask-once rule is not in personMatch.ts");
ok(bodyOf(dealOps, "async function marketBrokerOn").includes("samePersonAsk(") && bodyOf(dealOps, "async function addParty").includes("samePersonAsk("), "5: a broker or a person put on a deal is not asked about");
const { CONTACT } = await import("../server/entities/horizontal/contact");
ok(!!(CONTACT.facts as Record<string, unknown>).mayBeSameAs && !!(CONTACT.facts as Record<string, unknown>).sameAskedAt, "5: the contact contract keeps no may-be-the-same fact");

if (fails.length) { console.error(`check-flow11: ${fails.length} failed\n${fails.map((f) => `  - ${f}`).join("\n")}`); process.exit(1); }
console.log("check-flow11: the needs on the deal, the won space, the booking's deal and next step, the round's party and the ask-once fact each have one place, and every path reaches it");
process.exit(0);
