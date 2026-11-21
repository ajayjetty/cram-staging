/**
 * TWO P1 FIXES OF 10-23 KEPT IN THE BUILD (the owner's registry 10-25: fixed, but no free check held them).
 *  L72 (a booking kept a contact's old email): a booking's name, number and email are read through its contact by #id (the contract's
 *      follows, RC1 624b5bac0), never its own copy; the same for a held message's and a draft's recipients while they wait.
 *  L79 (a post was not linked to the entry of his knowledge it used, so approving the post did not approve the entry): a draft keeps the
 *      entries it used by #id (draftLinks.noteId; the one entry a turn read is linked when none was passed, 381a5756c), and his yes to
 *      the draft approves each internal one for public use (draftAct.ts runDraftAction -> knowledge.ts approveQuoted).
 * A build check ($0, no database, no model): fails with what it found.
 * Not covered: a booking with no contact tied keeps what was written (there is nothing to follow); which entry Claude passes.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");

// L72
const appt = src("server/entities/horizontal/appointment.ts");
for (const f of ["name", "phone", "email"]) {
  const col = `customer${f.charAt(0).toUpperCase()}${f.slice(1)}`;
  if (appt.indexOf(`${col}: contactNow(appointments.customerId, appointments.businessId, "${f}", appointments.${col})`) < 0) fails.push(`L72: a booking's ${f} is not read through its contact by #id`);
}
const def = src("server/entities/defineEntity.ts");
if (def.indexOf("for (const [fact, expr] of Object.entries(spec.follows ?? {}) as Array<[string, SQL]>)") < 0) fails.push("L72: the store does not read a contract's followed facts through their source");
const draftC = src("server/entities/horizontal/draft.ts");
if (draftC.indexOf("follows") < 0) fails.push("L72: a draft's recipients do not follow their contact while they wait");

// L79
const drafts = src("server/drafts.ts"), act = src("server/draftAct.ts"), know = src("server/knowledge.ts");
if (drafts.indexOf('note: "noteId"') < 0) fails.push("L79: a draft cannot keep an entry of his knowledge by #id");
if (drafts.indexOf('if (usable.length === 1) passed.push({ kind: "note", id: usable[0] });') < 0) fails.push("L79: the one entry a turn read is not linked to the draft made in it");
const run = act.slice(act.indexOf("export async function runDraftAction("), act.indexOf("async function runDraftActionOnce("));
if (run.indexOf("const n = await approveQuoted(businessId, draftId, loginColumn());") < 0 || run.indexOf('if ("text" in out)') < 0) fails.push("L79: his yes to a draft that went does not approve the entries it used");
if (know.indexOf("return (await draftLinksBy(businessId, { draftId: [draftId] })).map((r) => r.noteId)") < 0) fails.push("L79: the entries a draft used are not read from its typed links");

// A held message whose recipient was tied to no contact (made before held messages followed their contact) is repaired by its booking's
// person, by id (repairs.ts held_recipient_tie; the integrity check 10-25 found Priya's confirmation still on her old address).
const rep = src("scripts/rc1/repairs.ts");
if (rep.indexOf('"held_recipient_tie"') < 0 || rep.indexOf('if (cls === "held_recipient_tie")') < 0) fails.push("L72: a held message's recipient tied to no contact is not repaired");
if (fails.length) { console.error(`check-record-follows: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-record-follows: a booking's contact facts are read through the contact by #id (L72); a draft keeps the entries it used and his yes approves them (L79)");
