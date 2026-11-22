/**
 * THE CONTACT'S OPS, RUN BY change_record (the horizontal record tools rebuilt on the descriptions, 10-18).
 *
 * What the chat's contact tools did, written fresh as the contact door's own operations (records/horizontal.ts registers
 * them on the contact contract's door):
 *  - add (was add_customer): a NEW contact, or several from his file (`people`); only what he said is kept (provenance);
 *    a number or an email already on a contact means that contact, the same name is asked about, a name a contact he took
 *    off had is asked about, a name close to one on file is put to Claude to weigh; nothing is ever made or joined by a name.
 *  - update (was update_customer): his facts on the contact, each of its type; only what he said is kept; a note is added
 *    to the notes, never written over them.
 *  - merge (was merge_customers): the duplicate (targetId) folded into the one kept (`into`), through the one merge.
 *  - tag (was tag_customers): his tags put on, or taken off, several contacts by their #ids, as one change.
 *  - tie (was customer_entity): a company or entity tied to the person (targetId), by its #id, or added as a contact of its
 *    own when nobody on file has its name; `remove` unties them.
 *
 * WHO A PERSON IS, BY THE CONTACT CONTRACT (G3.4): an email or a number on file decides (contacts.ts holderOf, the
 * contract's own match, however the number is written); a name alone is only ever asked about, with the #ids of who it
 * could be. Every write goes through server/contacts.ts to the contact's store, inside the change set change_record runs
 * the op in: one transaction, its lines on the record of changes under one key, undone together.
 *
 * Shared code: it names no trade. A question to him is a refusal in his words (RefusedWrite): nothing of the call is kept.
 */
import { resultLine } from "../../sendResult";
import { z } from "zod";
import { inList } from "../../inList";
import { CONTACT } from "./contact";
import { pickFields, provenanceForm, type EntityContract } from "../defineEntity";
import { formBut, givenFields, neededFields, saidFields } from "../saidFields";
import { writtenSaid } from "../writtenSaid";
import { RefusedWrite } from "../store";
import { gateSaid } from "../../provenanceGate";
import type { Applied, ApplyCtx, OpSpec, Patch, RecordRow } from "../../records/types";
import { getCustomersByBusinessId, insertFeedItem, OptOutsNotRead, OPT_OUT_OF_ADDRESS_NOT_READ } from "../../db";
import { addContactWritten, holderOf, mergeContacts, writeContact, type ContactRow } from "../../contacts";
import { tieNewContact } from "../../contactTies";
import { heldByRemoved, heldByRemovedSay, optOutsSay, removedNamed } from "../../removedContact";
import { namedExactly, resolveAmong, resolvedData } from "../../resolver";
import { askOf, holdersOf, matchPerson, PERSON } from "../../personMatch";
import { contactsNotRead, contactsRead, logContactsNotRead } from "../../contactsRead";
import { roleOf, setEntityLink, tiesOf } from "../../contactEntities";
import { namePossessive } from "../../../shared/possessive";
import { backgroundWriteFailed } from "../../notRead";

/** A refusal in his words: the change set rolls back, nothing of it is kept, and the words are the answer. */
const refuse = (words: string): never => { throw new RefusedWrite(words); };

const CC = CONTACT as unknown as EntityContract;
/** The facts add and update take: the contact's create and update forms (its contract, rule 1), by its own field names. */
const ADD_FIELDS = formBut(CC.createShape);
/** What he said and what was guessed, by fact (defineEntity.ts provenanceForm; saidFields): a fact passed and not stated is not kept. */
/** What the add's gate does not hold (the owner's call, 10-20: the gate covers what it always covered). */
const ADD_UNGATED = {
  tags: "taken by the add since 10-20; not held by its gate", persona: "taken by the add since 10-20; not held by its gate",
  membershipEndsAt: "taken by the add since 10-20; not held by its gate", optInSms: "taken by the add since 10-20; not held by its gate",
  optInEmail: "taken by the add since 10-20; not held by its gate", lastVisitDate: "taken by the add since 10-20; not held by its gate",
  totalVisits: "taken by the add since 10-20; not held by its gate",
};
const ADD_SAID = saidFields(CC, ADD_FIELDS, ADD_UNGATED);
const ADD_PROVENANCE = provenanceForm([[CC, ADD_SAID]]);
const UPDATE_FIELDS = Object.keys(CONTACT.updateShape);
const UPDATE_PROVENANCE = provenanceForm([[CC, saidFields(CC, UPDATE_FIELDS)]]);
/** The tie's own form: the company or entity, and the contact facts it puts on a new one (their number, their email). */
const TIE_OWN = {
  entityId: z.number().int().positive().describe("The company's or entity's contact #id."),
  entity: z.string().trim().min(1).max(255).describe("The company or entity's name, VERBATIM: added as a contact of its own when nobody on file has it; a name on file is handed back with its #id."),
  newEntity: z.boolean().describe("true when he says the company named is a new one to add."),
  role: z.string().max(80).describe("Their role in it, VERBATIM: managing member, owner, signer."),
  phone: CONTACT.schemaOf("phone" as never) as unknown as z.ZodTypeAny,
  email: CONTACT.schemaOf("email" as never) as unknown as z.ZodTypeAny,
  remove: z.boolean().describe("true unties them."),
};
const TIE_PROVENANCE = provenanceForm([[CC, saidFields(CC, Object.keys(TIE_OWN))]]);

/** The facts held back, said after the answer (provenanceGate.ts gateSaid): "" when none were. */
const heldWords = (asked: string): string => (asked ? `\n\n${asked}` : "");

type C = { id: number; name: string; email?: string | null; phone?: string | null; notes?: string | null; address?: string | null; tags?: unknown };


/** A contact's ways to reach them, said beside their name. Pure. */
const reachOf = (c: C) => [c.phone, c.email].filter((x) => (x ?? "").trim()).join(", ") || "nothing to reach them on file";

/** A contact's row as the doors hand it out. Pure. */
const rowOf = (c: Pick<ContactRow, "id" | "name" | "email" | "phone"> & Partial<ContactRow>): RecordRow => ({
  id: c.id, label: c.name ?? `contact ${c.id}`,
  fields: { name: c.name, email: c.email ?? null, phone: c.phone ?? null, address: c.address ?? null, city: c.city ?? null, state: c.state ?? null, postalCode: c.postalCode ?? null, tags: c.tags ?? null },
});

// ── add ───────────────────────────────────────────────────────────────────────────

/**
 * A ROW OF HIS CONTACTS FILE (add's people), as read from his file: each value checked by the contact's contract one row at a
 * time, so a row it refuses is named and left out, and never refuses the file.
 */
/**
 * ONE ROW OF HIS CONTACTS FILE: each fact of a new contact (the create form, rule 1), words as read (each row is checked by
 * the contract one at a time, so one bad cell names its row and never fails the file); a figure, a day, a choice or a list
 * of its own type.
 */
const PEOPLE_ROW = z.object({
  ...Object.fromEntries(ADD_FIELDS.map((n) => {
    const d = CC.fields[n];
    const asRead = ["text", "words", "date", "datetime", "enum"].indexOf(d.kind) >= 0;
    const s = asRead ? z.string() : (d.schema as z.ZodTypeAny);
    return [n, s.optional().describe(CC.facts[d.fact].describe)];
  })),
  samePerson: z.boolean().optional().describe("Only on his file's or his word: false when this is a different person from the one of that name on file, true when it is that one."),
}).strict();

/** A contact to add, by the contract's own field names (each fact of its create form), and whether he said it is the one of that name on file. */
type AddArgs = { name?: string; email?: string; phone?: string; address?: string; city?: string; state?: string; postalCode?: string; samePerson?: boolean } & Record<string, unknown>;

/**
 * WHERE A LIST OF CONTACTS CAME FROM (the test lane's Flow 6, 10-15): rows passed while this turn opened an upload Claude
 * named a contact list, or a spreadsheet by its stored type, are from his file: "csv_import". Otherwise "manual".
 */
async function sourceOfList(businessId: number): Promise<string> {
  const ids = Array.from((await import("../../turnFiles")).filesOpenedThisTurn() ?? []);
  if (!ids.length) return "manual";
  // The files opened this turn, through the upload contract (none he took off).
  const { businessDocuments } = await import("../../../drizzle/schema");
  const { inArray } = await import("drizzle-orm");
  const { UPLOAD } = await import("./upload");
  const { rowsOf } = await import("../store");
  const docs = await rowsOf<typeof businessDocuments.$inferSelect>(UPLOAD, businessId, {}, { where: [inList(businessDocuments.id, ids)] });
  const SHEETS = new Set(["text/csv", "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
  return docs.some((d) => d.kind === "contact_list" || SHEETS.has(String(d.mimeType ?? "").toLowerCase())) ? "csv_import" : "manual";
}

type OneAdded = { added: true; row: ContactRow; text: string; note: string } | { added: false; text: string };

/**
 * ONE CONTACT, THROUGH EVERY CHECK (the old add_customer's rules, each kept): `added` only when a new contact row was
 * written. His contacts unreadable are never "nobody of that name"; whether an address had asked to be stopped, unreadable,
 * adds nothing.
 */
async function addOne(businessId: number, args: AddArgs & { name: string }, said: string, opts: { many?: boolean; source?: string }): Promise<OneAdded> {
  const no = (text: string): OneAdded => ({ added: false, text });
  const email = args.email?.trim().toLowerCase() || null;
  const phone = args.phone?.trim() || null;
  // Their address as he said it (Bug 397): kept whole, and never what tells two contacts apart.
  const address = args.address?.trim() || null;
  let onFile: C[];
  try { onFile = await contactsRead<C>(businessId); }
  catch (e) {
    logContactsNotRead("contact add", businessId, e);
    return no(contactsNotRead(`${args.name} was not added`));
  }
  const sameName = namedExactly(onFile, (c) => c.name, args.name);
  const someoneNew = args.samePerson === false;
  // A CONTACT IS ITS NUMBER OR ITS EMAIL, NEVER ITS NAME (the owner's word, 10-11): the contact contract's one match
  // (personMatch.ts, on contacts.ts holderOf). A number on one contact and the email on another is a question.
  const byNumber = phone ? holderOf(onFile, { phone })?.by : undefined;
  const byEmail = email ? holderOf(onFile, { email })?.by : undefined;
  if (byNumber && byEmail && byNumber.id !== byEmail.id) {
    return no(`That number belongs to ${byNumber.name} (#${byNumber.id}) and that email to ${byEmail.name} (#${byEmail.id}). Nothing was added or changed.`
      + `\n${resultLine({ ask: { which: "contact", byNumber: byNumber.id, byEmail: byEmail.id } }, [{ job: "change_a_record", kind: "contact", args: { op: "update" } }])}`);
  }
  const m = matchPerson(onFile, { name: args.name, ...(email ? { email } : {}), ...(phone ? { phone } : {}), ...(args.samePerson !== undefined ? { samePerson: args.samePerson } : {}) });
  if ("several" in m || "differs" in m) return no(`${askOf(m, "contacts", "change_record kind contact, op update", "targetId")}${"several" in m ? `\n${JSON.stringify({ next: [{ job: "new_client", args: { samePerson: false } }] })}` : ""}`);
  if ("one" in m) {
    const owner = m.one;
    const by = owner === byNumber ? "number" : owner === byEmail ? "email" : null;
    if (by && !namedExactly([owner], (c) => c.name, args.name).length) {
      return no(`That ${by} belongs to ${owner.name} (#${owner.id}). Is this them? Nothing was added or changed.`
        + `\n${JSON.stringify({ data: { ask: { contactId: owner.id, by } }, next: [{ job: "change_a_record", kind: "contact", ids: { targetId: owner.id }, args: { op: "update" } }, { job: "new_client" }] })}`);
    }
    const ownerEmail = (owner.email ?? "").trim().toLowerCase(), ownerAddress = (owner.address ?? "").trim();
    const newer = [
      email && ownerEmail !== email ? `the email ${email}` : "",
      phone && !holderOf([owner], { phone }) ? `the number ${phone}` : "",
      address && ownerAddress !== address ? `the address ${address}` : "",
    ].filter(Boolean);
    const withWhat = by ? `with that ${by}` : "under that name";
    if (!newer.length) return no(`${owner.name} is already in your contacts (#${owner.id}) ${withWhat}, so nothing was added.`);
    return no(`${owner.name} is already in your contacts (#${owner.id}) ${withWhat}, so nobody was added. Not on them yet: ${newer.join(" and ")}; nothing was changed.`
      + `\n${JSON.stringify({ data: { could: { contactId: owner.id, facts: newer } }, next: [{ job: "change_a_record", kind: "contact", ids: { targetId: owner.id }, args: { op: "update" } }, { job: "new_client", args: { samePerson: false } }] })}`);
  }
  // THE SAME EXACT NAME AS A CONTACT HE TOOK OFF HIS LIST (Bug 236): asked, with its #id; bringing them back keeps their
  // history, a second row would lose it. A failed read THROWS (G8): taken as "none removed", one would be added twice.
  if (!sameName.length && !someoneNew) {
    const removed = await removedNamed(businessId, args.name);
    if (removed.length) {
      const [gone] = removed;
      return no(`${gone.name} (#${gone.id}) was on your list before and was taken off. Bring them back, with their history, or add a new person of that name? Nothing was added.`
        + `\n${JSON.stringify({ data: { removed: { contactId: gone.id }, alsoRemoved: removed.slice(1).map((r) => r.id) }, next: [{ job: "change_a_record", kind: "contact", ids: { targetId: gone.id }, args: { op: "restore", ...(email ? { email } : {}), ...(phone ? { phone } : {}) } }, { job: "new_client", args: { samePerson: false } }] })}`);
    }
  }
  // A NAME NOT ON FILE WHOLE IS PUT TO CLAUDE WITH HIS CONTACTS BEFORE ANYONE IS ADDED (item 2.8; DECISIONS 1bi, 1cd): code compares
  // names only whole, so a name written another way is Claude's to see among the candidates; samePerson false (his word, someone new)
  // adds them, a #id is the one on file. With no contact on file there is no one it could be, so nothing is asked (desk 1ep).
  if (!sameName.length && args.samePerson === undefined && onFile.length) {
    const r = resolveAmong(businessId, "contact", onFile, (c) => c.id, (c) => c.name, args.name);
    return no(`Not added yet: ${args.name} is not in your contacts by that whole name. Nothing was added or changed. If none of the candidates is this person, call new_client again with samePerson [false]; do not use change_record, which needs a contact on file.`
      + `\n${JSON.stringify({ data: { ...resolvedData(r), name: args.name }, next: [{ job: "change_a_record", kind: "contact", args: { op: "update" } }, { job: "new_client", args: { samePerson: false } }] })}`);
  }
  // An email or a number a contact he took off his list still holds: said as that (Bug 236). Read strictly.
  const stopped = await heldByRemoved(businessId, email, phone);
  if (stopped) return no(`${heldByRemovedSay(stopped, !someoneNew && !namedExactly(onFile, (c) => c.name, stopped.name ?? "").length)} Nothing was added.`);
  let w: Awaited<ReturnType<typeof addContactWritten>>;
  try {
    // Every fact of the create form he gave (rule 1), the email, number and address as they are compared above.
    w = await addContactWritten(businessId, {
      ...givenFields(args, ADD_FIELDS), name: args.name, email, phone, address,
    } as never, { source: opts.source ?? "manual" /* rule4-ok: the caller's option, the starting source written when created */, said: said || `Add ${args.name}`, tie: "none" });
  } catch (e) {
    // WHETHER THE ADDRESS HAD OPTED OUT COULD NOT BE READ: said, and nothing is saved (the test lane, 10-10).
    if (e instanceof OptOutsNotRead) return no(`Not added: ${OPT_OUT_OF_ADDRESS_NOT_READ}. Nothing was saved for ${args.name}.`);
    throw e;
  }
  if (!w.ok) {
    if (w.clash) return no(`You already have a contact with that ${email ? "email" : "phone number"}, so I did not add a second one.`);
    // One row of his file refused names that row; the others are added (rule 3).
    return opts.many ? no(w.refused) : refuse(w.refused);
  }
  const row = w.row as ContactRow;
  // What a removed contact with this address had asked for stays with it (contacts.ts; Bug 236).
  const keptOut = optOutsSay({ email: !!email && row.optInEmail === false, sms: !!phone && row.optInSms === false });
  // A NOTIFICATION ON HIS TODAY (it tells him; the record of changes is the audit).
  if (!opts.many) await insertFeedItem({
    businessId, feedType: "task_update", agentType: "system",
    content: `👥 Added ${args.name}${email ? ` (${email})` : ""} to your customers.`,
    metadata: { link: "/review-requests", cta: "View customers" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  // WHAT IS ON FILE (rule 5): the contact as its store wrote it, never what was sent.
  const where = [row.address, row.city, row.state, row.postalCode].map((x) => String(x ?? "").trim()).filter(Boolean).join(", ");
  return {
    added: true, row, note: keptOut,
    text: `Done. ${row.name}${row.email ? ` (${row.email})` : ""} is in your contacts${where ? `, at ${where}` : ""}${sameName.length ? `, beside ${sameName.length === 1 ? "another contact" : `${sameName.length} other contacts`} of the same name` : ""} (#${row.id}).`,
  };
}

/**
 * THE TRADE'S SENTENCE ABOUT A NEW CONTACT, SAID IN THE REPLY (contactTies.ts tieNewContact, the hook every door calls): run
 * once the add is on file (Applied.afterCommit), its words said after the add's own, as the old add_customer said them.
 */
const tiesSaid = (businessId: number, added: Array<{ id: number; name: string }>) => async (): Promise<string> => {
  let said = "";
  for (const c of added) said += await tieNewContact(businessId, c);
  return said.trim();
};

/**
 * SEVERAL CONTACTS IN ONE CALL (Flow 6 row 1, 10-05): the rows Claude read from his contacts file. Each row is checked by the
 * contact's contract and goes through every check of one contact; a row not added is named with its reason; nothing is
 * dropped. One feed line for the lot. The rows are his file's: each is kept as it was read.
 */
async function addMany(businessId: number, people: AddArgs[], said: string): Promise<Applied> {
  const added: Array<{ id: number; name: string }> = [];
  const notAdded: string[] = [];
  const source = await sourceOfList(businessId);
  for (let i = 0; i < people.length; i++) {
    const row = people[i];
    const name = (row.name ?? "").trim();
    const email = (row.email ?? "").trim();
    if (!name) { notAdded.push(`row ${i + 1}${email ? ` (${email})` : ""}: no name, not added`); continue; }
    // The contract's own check of each value, one row at a time.
    const bad = Object.entries(givenFields({ ...row, email, name }, ADD_FIELDS))
      .find(([k, v]) => !CONTACT.schemaOf(k as "email").safeParse(v).success);
    if (bad) { notAdded.push(bad[0] === "email" ? `${name}: "${email}" is not an email address, not added` : `${name}: the ${CONTACT.fieldLabel(bad[0])} "${String(bad[1]).trim()}" could not be kept as one, not added`); continue; }
    const out = await addOne(businessId, { ...row, name }, said, { many: true, source });
    if (out.added) added.push({ id: out.row.id, name }); else notAdded.push(`${name}: ${out.text}`);
  }
  if (added.length) {
    await insertFeedItem({
      businessId, feedType: "task_update", agentType: "system",
      content: `👥 Added ${added.length} contact${added.length === 1 ? "" : "s"} to your customers.`,
      metadata: { link: "/review-requests", cta: "View customers" },
    }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  }
  const label = `${added.length} of ${people.length} contacts`;
  return {
    before: { id: 0, label, fields: {} }, after: { id: 0, label, fields: {} }, wrote: added.length > 0, changed: [],
    said: [
      `${added.length} of ${people.length} added to your contacts${added.length ? `: ${added.map((a) => `${a.name} (#${a.id})`).join(", ")}` : ""}.`,
      ...(notAdded.length ? [`Not added (${notAdded.length}):`, ...notAdded.map((l) => `- ${l}`)] : []),
    ].join("\n"),
    ...(added.length ? { afterCommit: tiesSaid(businessId, added) } : {}),
  };
}

async function addContactOp(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const people = Array.isArray(patch.people) ? (patch.people as AddArgs[]) : [];
  if (people.length) return addMany(businessId, people, ctx.reason);
  // What he said, by fact: a fact passed and not stated is not kept, and is asked back.
  const { patch: kept, asked } = gateSaid(ADD_PROVENANCE, patch, neededFields(CC, ADD_SAID), "op add again with the fact named in stated keeps it.");
  const name = String(kept.name ?? "").trim();
  if (!name) return refuse(`Who should I add? Nothing was added.${heldWords(asked)}`);
  const out = await addOne(businessId, { ...(kept as AddArgs), name }, ctx.reason, {});
  if (!out.added) return refuse(`${out.text}${heldWords(asked)}`);
  const after = rowOf(out.row);
  return {
    before: { id: after.id, label: after.label, fields: {} }, after, 
    changed: Object.keys(kept).filter((k) => (ADD_FIELDS as readonly string[]).indexOf(k) >= 0).map((field) => ({ field, after: String(after.fields[field] ?? kept[field] ?? "") })),
    said: `${out.text}${out.note}${heldWords(asked)}`,
    afterCommit: tiesSaid(businessId, [{ id: out.row.id, name }]),
  };
}

// ── update ────────────────────────────────────────────────────────────────────────

/**
 * HIS FACTS ON ONE CONTACT (the old update_customer, on its #id): each of its type; only what he said is kept; a note is
 * added to the notes, never written over them; an email or a number another contact has is refused before anything is
 * written (the door's check); what a removed contact with this email or number had asked for goes with it.
 */
async function updateContactOp(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const before = row!;
  const { patch: kept, asked } = gateSaid(UPDATE_PROVENANCE, patch, [], `change_record kind contact, op update, targetId ${before.id}, with the fact named in stated keeps it.`);
  const facts: Record<string, unknown> = Object.fromEntries(Object.entries(kept).filter(([k]) => UPDATE_FIELDS.indexOf(k) >= 0));
  // A note is added to his notes, never put in their place.
  if (typeof facts.notes === "string") {
    const current = await (await import("../../contacts")).contactRow(businessId, before.id);
    facts.notes = [current?.notes, facts.notes.trim()].filter(Boolean).join("\n");
  }
  if (!Object.keys(facts).length) return refuse(asked ? `Nothing was changed for ${before.label}.${heldWords(asked)}` : `What should change for ${before.label}: the number, the email, the address, the name or a note?`);
  let w: Awaited<ReturnType<typeof writeContact>>;
  try { w = await writeContact(businessId, before.id, facts, { op: "update", said: ctx.reason }); }
  catch (e) {
    if (e instanceof OptOutsNotRead) return refuse(`Not changed: ${OPT_OUT_OF_ADDRESS_NOT_READ}. Nothing changed.`);
    throw e;
  }
  if (!w.ok) return refuse(w.clash ? `Another contact already has that ${facts.email ? "email" : "number"}, so nothing changed for ${before.label}.` : w.refused);
  const carried = optOutsSay({ email: w.changed.indexOf("optInEmail") >= 0 && w.after.facts.optInEmail === false, sms: w.changed.indexOf("optInSms") >= 0 && w.after.facts.optInSms === false }).trim();
  const after: RecordRow = { id: before.id, label: w.after.label, fields: { ...before.fields, ...Object.fromEntries(w.changed.map((f) => [f, (w as { after: { facts: Record<string, unknown> } }).after.facts[f] ?? null])) } };
  const note = [carried, asked].filter(Boolean).join("\n\n");
  return {
    before, after, wrote: w.changed.length > 0,
    changed: w.changed.map((field) => ({ field, before: String(before.fields[field] ?? ""), after: String(after.fields[field] ?? "") })),
    ...(note ? { note } : {}),
  };
}

/**
 * AN UPDATE WITH ONLY AN EMAIL OR A NUMBER (the old update_customer's rule, 10-11: a number or an email a contact has is that
 * contact): its holder, by the contact contract's match (personMatch.ts holdersOf), is the contact acted on; several holding
 * it is a question with their #ids; nobody holding it is said. Run by change_record only when no targetId is passed.
 */
async function holderOfPatch(businessId: number, patch: Patch): Promise<{ id: number } | { ask: string } | null> {
  const email = typeof patch.email === "string" && patch.email.trim() ? patch.email.trim().toLowerCase() : null;
  const phone = typeof patch.phone === "string" && patch.phone.trim() ? patch.phone.trim() : null;
  if (!email && !phone) return null;
  const what = [email ? "that email" : "", phone ? "that number" : ""].filter(Boolean).join(" or ");
  let holders: Awaited<ReturnType<typeof holdersOf>>;
  try { holders = await holdersOf(businessId, { email, phone }); }
  catch (e) {
    logContactsNotRead("contact update", businessId, e);
    return { ask: contactsNotRead("nothing was changed") };
  }
  if (holders.length === 1) return { id: holders[0].id };
  if (!holders.length) return { ask: `Nobody in your contacts has ${what}. Which contact is this? Nothing was changed.\n${resultLine({ ask: { which: "contact", holders: [] } }, [{ job: "change_a_record", kind: "contact", args: { op: "update" } }])}` };
  return { ask: `${holders.length} contacts have ${what}: ${holders.map((c) => `${c.name} (#${c.id}, ${reachOf(c)})`).join("; ")}. Which one? Nothing was changed.\n${resultLine({ ask: { which: "contact", holders: holders.map((c) => c.id) } }, [{ job: "change_a_record", kind: "contact", args: { op: "update" } }])}` };
}

// ── merge ─────────────────────────────────────────────────────────────────────────

/** The duplicate (the record) folded into the one kept: everything moves over, one entry stays (contacts.ts mergeContacts). */
async function mergeContactOp(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const drop = row!;
  const into = Number(patch.into);
  if (into === drop.id) return refuse("Those are the same entry. Nothing to merge.");
  const onList = (await getCustomersByBusinessId(businessId)) as C[];
  const keep = onList.find((c) => c.id === into);
  if (!keep) return refuse(`There is no contact #${into} on your list. Nothing was merged.`);
  if (!onList.some((c) => c.id === drop.id)) return refuse(`${drop.label} (#${drop.id}) is not on your list. Nothing was merged.`);
  const { moved } = await mergeContacts(businessId, keep.id, drop.id, { said: ctx.reason || `Merge ${drop.label} into ${keep.name}` });
  return {
    before: drop, after: { ...drop, fields: { ...drop.fields, mergedIntoId: keep.id } }, 
    changed: [{ field: "merged into", before: "", after: `${keep.name} (#${keep.id})` }],
    said: `Done. ${drop.label} is folded into ${keep.name}${moved.length ? `: ${moved.join(", ")} moved over` : ""}. One entry now.`,
  };
}

// ── tag ───────────────────────────────────────────────────────────────────────────

/** His tags put on (or taken off) the contacts Claude names by their #ids (G3.13), as one change; each through the store. */
async function tagContactsOp(businessId: number, _row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const all = (await getCustomersByBusinessId(businessId)) as C[];
  const wantTags = (patch.tags as string[]).map((t) => t.trim()).filter(Boolean);
  const remove = patch.remove === true;
  const tagKey = (t: string) => t.toLowerCase();
  const matched: string[] = [];
  const missing: string[] = [];
  for (const id of patch.contactIds as number[]) {
    const hit = all.find((c) => c.id === id);
    if (!hit) { missing.push(`#${id}`); continue; }
    const current = Array.isArray(hit.tags) ? (hit.tags as string[]) : [];
    const next = remove
      ? current.filter((t) => !new Set(wantTags.map(tagKey)).has(tagKey(t)))
      : [...current, ...wantTags.filter((t) => !new Set(current.map(tagKey)).has(tagKey(t)))];
    const w = await writeContact(businessId, hit.id, { tags: next.length ? next : null }, { op: "tags", said: ctx.reason || `${remove ? "Removed" : "Tagged"} ${wantTags.join(", ")}` });
    if (!w.ok && !w.missing) refuse(w.refused);
    // Each contact's tags as its store holds them now (rule 5).
    if (w.ok) matched.push(`${String(w.after.facts.name ?? hit.name)} (${Array.isArray(w.after.facts.tags) && (w.after.facts.tags as string[]).length ? (w.after.facts.tags as string[]).join(", ") : "no tags"})`);
    else missing.push(`#${id}`);
  }
  const verb = remove ? "Removed" : "Tagged";
  const tagList = wantTags.join(", ");
  if (!matched.length) return refuse(`None of those is in your contacts, so nobody was ${remove ? "changed" : "tagged"}.\n${resultLine({ notFound: missing }, [{ job: "change_a_record", kind: "contact", args: { op: "tag" } }])}`);
  // A NOTIFICATION ON HIS TODAY (it tells him where to use the tag; the record of changes is the audit).
  await insertFeedItem({
    businessId, feedType: "task_update", agentType: "system",
    content: `🏷️ ${verb} ${matched.join(", ")} ${remove ? "→ removed" : "with"} "${tagList}". Target them as an audience in the Marketer.`,
    metadata: { link: "/retention", cta: "View contacts" },
  }).catch((e) => backgroundWriteFailed("the note to his feed", e));
  const miss = missing.length ? ` (no contact of yours is ${missing.join(", ")})` : "";
  const label = `${matched.length} contact${matched.length === 1 ? "" : "s"}`;
  return {
    before: { id: 0, label, fields: {} }, after: { id: 0, label, fields: {} }, changed: [],
    said: `Done: ${verb.toLowerCase()} "${tagList}". On file now: ${matched.join("; ")}${miss}.`
      + (remove ? "" : `\n${resultLine({ tags: wantTags }, [{ job: "create_campaign", args: { tags: wantTags } }, { job: "send_campaign", args: { tags: wantTags } }])}`),
  };
}

// ── tie (a company or entity) ─────────────────────────────────────────────────────

/**
 * ONE CLIENT, SEVERAL COMPANIES OR ENTITIES (the realtor's #3527; contactEntities.ts): the person is the record; the entity by
 * its #id, or added as a contact of its own (with its own phone and email) when nobody on file has its name. A name on file
 * is handed back with its #id, never tied by the name. `remove` unties them. Nothing is sent.
 */
async function tieContactOp(businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx): Promise<Applied> {
  const person = row!;
  const nothing = "Nothing was tied.";
  const { patch: a, asked } = gateSaid(TIE_PROVENANCE, patch, [], "op tie again with the fact named in stated keeps it.");
  const all = (await getCustomersByBusinessId(businessId)) as C[];
  const entityName = String(patch.entity ?? "").trim();
  const entityId = typeof patch.entityId === "number" ? patch.entityId : null;
  if (entityId == null && !entityName) return refuse(`Which company or entity? ${nothing}\n${resultLine({ missing: ["entityId", "entity"] }, [{ job: "change_a_record", kind: "contact", args: { op: "tie" } }])}`);
  let entity = entityId != null ? all.find((c) => c.id === entityId) : undefined;
  if (entityId != null && !entity) return refuse(`There is no contact #${entityId}. ${nothing}`);
  const phone = String(a.phone ?? "").trim(), email = String(a.email ?? "").trim().toLowerCase();
  const remove = patch.remove === true;
  const role = roleOf(patch.role);
  const lines: string[] = [];
  let madeNew: { id: number; name: string } | null = null;
  if (!entity) {
    // A COMPANY BY ITS NAME IS FOUND BY THE ONE RESOLVER (item 2.8): the name equal whole, or every contact for Claude to read; it is
    // never tied by a name. A new company of that name only on his word (newEntity).
    if (patch.newEntity !== true || remove) {
      const r = resolveAmong(businessId, "contact", all, (c) => c.id, (c) => c.name, entityName);
      // The one he means by #id, or, on his word that it is a new company, the company added (newEntity): each a next step, as data.
      return refuse(`${nothing}\n${resultLine({ ...resolvedData(r) }, [{ job: "change_a_record", kind: "contact", args: { op: "tie" } }, { job: "change_a_record", kind: "contact", args: { op: "tie", entity: entityName, newEntity: true } }])}${heldWords(asked)}`);
    }
    const holder = holderOf(all, { email, phone });
    if (holder) return refuse(`That ${holder.holds} belongs to ${holder.by.name} (#${holder.by.id}). ${nothing}\n${resultLine({ holder: { contactId: holder.by.id, holds: holder.holds } }, [{ job: "change_a_record", kind: "contact", args: { op: "tie", entityId: holder.by.id } }])}`);
    const w = await addContactWritten(businessId, { name: entityName, email: email || null, phone: phone || null }, { source: "manual", said: ctx.reason, tie: "none" });
    if (!w.ok) return refuse(w.refused);
    entity = w.row as C;
    madeNew = { id: entity.id, name: entityName };
    // As its store wrote it (rule 5).
    lines.push(`Added ${entity.name} to your contacts (#${entity.id})${[entity.phone, entity.email].filter(Boolean).length ? ` with ${[entity.phone, entity.email].filter(Boolean).join(" and ")}` : ""}.`);
  } else if (phone || email) {
    const put: Record<string, string> = {};
    const changed: string[] = [];
    if (email && (entity.email ?? "").toLowerCase() !== email) {
      const holder = holderOf(all, { email }, entity.id);
      if (holder) return refuse(`${holder.by.name} (#${holder.by.id}) already has that email. ${nothing}`);
      put.email = email; changed.push(`email: ${entity.email ?? "not on file"} → ${email}`); // Rule 4
    }
    if (phone && !holderOf([entity], { phone })) {
      const holder = holderOf(all, { phone }, entity.id);
      if (holder) return refuse(`${holder.by.name} (#${holder.by.id}) already has that number. ${nothing}`);
      put.phone = phone; changed.push(`number: ${entity.phone ?? "not on file"} → ${phone}`); // Rule 4
    }
    if (changed.length) {
      const w = await writeContact(businessId, entity.id, put, { said: ctx.reason, op: "update" });
      if (!w.ok) return refuse(w.refused);
      // What the store changed, by its labels and the values on file now (rule 5).
      lines.push(`${entity.name}: ${writtenSaid(CC, w).join("; ")}.`);
    }
  }
  if (entity.id === person.id) return refuse(`${person.label} cannot be their own entity. ${nothing}`);
  const ok = await setEntityLink(businessId, person.id, entity.id, role, remove, ctx.reason, null);
  if (!ok) return refuse(`I could not tie ${entity.name} to ${person.label} just now. ${nothing}`);
  // Tied to a company with open deals: the trade puts them on those deals as the company's contact (L132), said with the tie.
  const onDeals = remove ? null : await (async () => { const { moduleById } = await import("../../verticals/registry"); const { moduleForBusiness } = await import("../../verticalModule");
    return moduleById(await moduleForBusiness(businessId))?.personTied?.(businessId, person.id, entity!.id, ctx.reason) ?? null; })();
  // The person's companies and entities as they are now, read in this change (its own writes are seen).
  const now = (await getCustomersByBusinessId(businessId)) as C[];
  const me = now.find((c) => c.id === person.id);
  const theirs = (me ? (await tiesOf(businessId, [me.id])).get(me.id)! : []).filter((l) => !l.of)
    .map((l) => { const c = now.find((x) => x.id === l.contactId); return c ? `- ${c.name} (#${c.id})${l.role ? `, ${l.role}` : ""}${c.phone ? ` · ${c.phone}` : ""}${c.email ? ` · ${c.email}` : ""}` : null; }).filter(Boolean);
  return {
    before: person, after: person, 
    changed: [{ field: remove ? "untied" : "tied", after: `${entity.name} (#${entity.id})${role ? `, ${role}` : ""}` }],
    said: [
      ...lines,
      remove ? `${entity.name} (#${entity.id}) is no longer tied to ${person.label} (#${person.id}). Both contacts stay.` : `Tied: ${entity.name} (#${entity.id}) is one of ${namePossessive(person.label)} entities, on file.`,
      theirs.length ? `${namePossessive(person.label)} companies and entities:\n${theirs.join("\n")}` : `${person.label} has no company or entity tied now.`,
      ...(onDeals ? [onDeals] : []),
      "Nothing was sent to anyone.",
    ].join("\n") + heldWords(asked),
    ...(madeNew ? { afterCommit: tiesSaid(businessId, [madeNew]) } : {}),
  };
}

// ── the ops ───────────────────────────────────────────────────────────────────────

/** The contact door's ops with their own behaviour (records/horizontal.ts puts them on the contact contract's door). */
export const CONTACT_OPS: Record<string, OpSpec> = {
  add: {
    // A NEW CONTACT IS ADDED BY new_client ONLY (plan 11-03, batch A: a second way to make a client deleted from the chat).
    internal: true, tool: "new_client", effect: "internal", creates: true, fields: [],
    describe: "add a new contact, or several from his file (people)",
    form: {
      ...pickFields(CONTACT.updateShape as Record<string, z.ZodTypeAny>, ADD_FIELDS),
      samePerson: PERSON.shape.samePerson,
      people: z.array(PEOPLE_ROW).describe("Several at once (his contacts file), in place of name: each row as read."),
      ...ADD_PROVENANCE.shape,
    },
    notOnCard: ["stated", "inferred", "people", "samePerson"],
    run: addContactOp,
    example: { say: "add Dana Reyes, dana@reyes.example", patch: { name: "Dana Reyes", email: "dana@reyes.example", stated: ["name", "email"] } },
  },
  update: {
    effect: "internal", describe: "correct or add their facts: name, email, number, address, tags, his notes (a note is added to the notes); with no targetId, the contact holding the email or number passed is the one changed",
    fields: UPDATE_FIELDS,
    form: { ...UPDATE_PROVENANCE.shape },
    notOnCard: ["stated", "inferred"],
    run: updateContactOp,
    targetOf: holderOfPatch,
    example: { say: "change Dana's number to 650 555 0142", patch: { phone: "650 555 0142", stated: ["phone"] } },
  },
  merge: {
    effect: "internal", describe: "fold this duplicate contact into the one kept (into, its #id): everything moves onto the kept one",
    fields: ["into"], form: { into: z.number().int().positive().describe("The #id of the contact that stays.") },
    run: mergeContactOp,
    example: { say: "J. Ruiz is the same person as Jose Ruiz #14, keep Jose", patch: { into: 14 } },
  },
  tag: {
    effect: "internal", noTarget: true, describe: "put his tags on several contacts by their #ids, or take them off (remove true)",
    form: {
      contactIds: z.array(z.number().int().positive()).min(1).describe("The contacts, each by their #id."),
      tags: z.array(z.string().trim().min(1)).min(1).describe("His tags, each as he said it."),
      remove: z.boolean().optional().describe("true takes these tags off instead."),
    },
    run: tagContactsOp,
    example: { say: "tag Dana and Sam as VIP", patch: { contactIds: [12, 15], tags: ["VIP"] } },
  },
  tie: {
    effect: "internal", describe: "tie a company or entity to this person (entityId, or entity by name for a new one; remove true unties them)",
    fields: Object.keys(TIE_OWN),
    form: { ...TIE_OWN, ...TIE_PROVENANCE.shape },
    notOnCard: ["stated", "inferred", "newEntity"],
    run: tieContactOp,
    example: { say: "Dana is managing member of Reyes Holdings LLC", patch: { entity: "Reyes Holdings LLC", newEntity: true, role: "managing member" } },
  },
};
