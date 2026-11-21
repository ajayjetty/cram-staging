/**
 * One email to one person, in the owner's words (email_person). Every business has this.
 *
 * Found 2026-09-29 on the owner's own session: "send an email to <address> telling him the
 * Palo Alto deal is the best for him, he's from NYC and a businessman" was answered "I can't
 * write and send a one-off personal email". The only email tools were campaigns, which write
 * marketing copy for a list; nothing wrote a note to one person. Claude writes the email
 * (it has what the conversation and the records said); this tool only sends it.
 *
 * It sends, so it is band 3 (shared/bands.ts): the chat holds the exact call, shows the owner
 * the email, and runs it only on their yes (server/heldSteps.ts). The switch in routers.ts runs
 * it only on the owner's own sentence, never on an unattended step. From the business's name,
 * replies to the business's own email; sendEmail keeps it in the sent log and never sends the
 * same message to the same person twice.
 */
import { namedExactly } from "./resolver";
import { backgroundWriteFailed } from "./notRead";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { aiTasks, chatMessages } from "../drizzle/schema";
import { getBusinessDocumentOf, getCustomersByBusinessId, getDb, insertFeedItem, getChatHistory } from "./db";
import { contactsNotRead, contactsRead, logContactsNotRead } from "./contactsRead";
import { closeHeldStep, heldStepOf, registerHeldTitle } from "./heldSteps";
import { registerHoldArgs, registerHoldNote, registerHoldRefusal, registerHoldSaved } from "./holdNotes";
import { sendToContacts, type SendApproval } from "./sendDoor";
import { logDone } from "./today";
import { currentThread, threadColumn } from "./_core/threadScope";
import { forClaude, idOf } from "./whichOne";

type Biz = { id: number; name: string; email?: string | null } & Record<string, unknown>;
export type EmailPersonArgs = {
  to?: string; subject?: string; body?: string; toName?: string | null; toProblem?: string; toAsked?: string;
  /** Settled at the hold: no address to send to (nobody named, nobody of that name, or the person has no email), so the words are kept as a draft. */
  toMissing?: boolean;
  /**
   * Settled at the hold, for a person found by NAME: where they stand in the trade's own records, in its words
   * ("the tenant on 40 Carrow Lane"), so the card says which person this is before his yes. Absent for an
   * address he gave, and on an account whose trade has nothing to say.
   */
  toStanding?: string;
  /** The contact it goes to, by id, as Claude passed it: the person is chosen by id, never by a piece of a name. */
  contactId?: unknown;
  /** The "Draft, no email yet" task this email is the sent form of, by id, as Claude passed it: that draft is folded in. */
  draftId?: unknown;
  /** His uploads to attach, by file id, as Claude passed them (Flow 5 bridge, 10-06). */
  attach?: unknown;
  /** The deal it is about, by id, as Claude passed it (a trade with deals widens the tool by it): a draft kept for want of an address is kept on that deal. */
  dealId?: unknown;
  /** Settled at the hold: each attached upload's id and name, so the card names it and the yes sends exactly it. */
  attachFiles?: Array<{ id: number; fileName: string }>;
  /** Settled at the hold: why an attachment cannot go (not his file, or only its text was kept). */
  attachProblem?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Person = { id?: number | null; name?: string | null; email?: string | null };

/**
 * Who the email goes to: the contact Claude passed by id, an address as said, or the one person
 * on file whose whole name is exactly the name said. A piece of a name is never matched; a name
 * that is no one's whole name, or more than one person's, is said back with what to pass. Pure, so it is tested.
 */
export function recipientFor(to: string, people: Person[], contactId?: unknown): { ok: true; email: string; name: string | null; /** The contact, when found by name. */ id?: number } | { ok: false; why: string; /** The people a name fits, when it fits more than one. */ several?: Person[]; /** There is no address to send to: nobody was named, nobody of the name is on file, or they have no email. */ missing?: true } {
  const said = to.trim();
  const byId = idOf(contactId);
  if (byId != null) {
    const p = people.find((x) => x.id === byId);
    if (!p) return { ok: false, why: `There is no contact #${byId} on file. Say their email address or which contact it is.`, missing: true };
    // ON FILE WITH NO EMAIL, AND AN ADDRESS PASSED BESIDE THEM (pass 2, N9, task #691: the listing broker Avery Garcia, #2269, was
    // made with the deal and no address, while the listing holds the broker's address; the email was kept as a draft). It goes to
    // the address passed, under their name; the hold still checks the address is his or on file.
    // parse-only: an email address's format, in the recipient Claude passed
    if (!p.email && EMAIL_RE.test(said)) return { ok: true, email: said, name: p.name ?? null, id: byId };
    if (!p.email) return { ok: false, why: `${p.name} is on file with no email address. Say it and I will send it there.`, missing: true };
    return { ok: true, email: p.email, name: p.name ?? null, id: byId };
  }
  if (!said) return { ok: false, why: "Who should it go to? Say an email address or the name of someone on file.", missing: true };
  // parse-only: an email address's format, in the recipient Claude passed
  if (EMAIL_RE.test(said)) {
    const known = people.find((p) => (p.email ?? "").toLowerCase() === said.toLowerCase());
    return { ok: true, email: said, name: known?.name ?? null };
  }
  // A NAME NEVER CHOOSES WHO IT GOES TO (G3.15, rule 4): the people of that whole name are listed with their #ids, and it
  // goes to the one he names by contactId; nothing is sent to a name.
  // parse-only: names on file shown as candidates with their #ids; nothing is sent to a name
  const hits = namedExactly(people, (p) => p.name, said);
  if (!hits.length) return { ok: false, why: `Nobody on file has the whole name "${said}". Say their email address, or which contact it is, and I will send it there.`, missing: true };
  // Told apart by what is on each (the test lane, 10-10: two people of one name were listed by the name alone).
  return { ok: false, why: `${hits.length === 1 ? `${hits[0].name} is on file` : `${hits.length} people on file match "${said}"`}: ${hits.map((p) => `${p.name} (#${p.id}, ${(p.email ?? "").trim() || "no email on file"})`).join("; ")}. ${hits.length === 1 ? "Is it them?" : "Which one?"}`, several: hits };
}

/**
 * An address Claude typed is taken only when it is one the owner gave or one on file: in his
 * sentence as written, or on a customer's row. One made up from a name ("dana@some-guess.example"
 * for "email Dana") is neither, and is never sent to (found by review of the merge, 10-01). Pure.
 */
export function addressBacked(email: string, people: Person[], said: string | null | undefined): boolean {
  const low = email.trim().toLowerCase();
  if (!low) return false;
  // owner-held: an outbound send guard that reads his sentence for the address (the sweep of 10-05 kept it for his word)
  return people.some((p) => (p.email ?? "").trim().toLowerCase() === low) || (said ?? "").toLowerCase().includes(low);
}

/**
 * WHO IT GOES TO IS SETTLED AT THE HOLD, so the yes sends to exactly who was shown. The name
 * used to be resolved only after the yes: the hold read "to: Sam" and the email then went to an
 * address the owner had never seen. Here the name becomes its one address (or the reason it
 * could not), a typed address is checked against his words and the records, and the step is
 * saved with that. Pure but for the read of the customers.
 */
export async function settleRecipient(businessId: number, args: EmailPersonArgs, said?: string): Promise<EmailPersonArgs> {
  const to = String(args.to ?? "").trim();
  // Unreadable: not "nobody by that name" (the build lane's sweep, 10-10); nothing is held, and that is said.
  let people: Person[];
  try { people = await contactsRead<Person>(businessId); } catch (e) {
    logContactsNotRead("email_person", businessId, e);
    return { ...args, to: "", toName: null, toAsked: to, toProblem: contactsNotRead("who this email goes to could not be found") };
  }
  const who = recipientFor(to, people, args.contactId);
  // The name Claude passed is kept beside the problem, so a check at the hold can tell who it was for.
  if (!who.ok && who.several?.length) {
    // SEVERAL PEOPLE OF THAT NAME ARE TOLD APART BY WHERE EACH STANDS, not by an address alone (the test lane's
    // read, 10-10): the same fact the card of one person carries, from the trade's own rows. Nothing else about
    // the question changes; an account whose trade has nothing to say reads as it always did.
    const { contactStandingFor } = await import("./verticalModule");
    const each: string[] = [];
    for (const p of who.several) {
      const standing = typeof p.id === "number" ? await contactStandingFor(businessId, p.id) : null;
      each.push(`${p.name} (${(p.email ?? "").trim() || "no email on file"})${standing ? `, ${standing}` : ""}`);
    }
    const matched = Number.parseInt(who.why, 10);
    return { ...args, to: "", toName: null, toAsked: to, toProblem: `${Number.isFinite(matched) ? matched : who.several.length} people on file match "${to}": ${each.join("; ")}. Which one?` };
  }
  if (!who.ok) return { ...args, to: "", toName: null, toAsked: to, toProblem: who.why, ...(who.missing ? { toMissing: true } : {}) };
  // HIS OWN WORDS IN THIS CONVERSATION COUNT, NOT ONLY THIS MESSAGE (a tester's live turn, 10-08: "Their email is
  // v@x, email them the survey", then "send it": the email was held again with no address, because "send it" does
  // not hold the address he gave one message earlier). The address must still be his or on file; where he said it
  // is this conversation's own messages from him, newest twenty.
  // A CONVERSATION THAT CANNOT BE READ CHECKS NOTHING (G8, 10-17): the address is not held on a guess; he is told why.
  let earlier = "";
  // parse-only: an email address's format, in the recipient Claude passed
  if (EMAIL_RE.test(to) && !addressBacked(to, people, said)) {
    try { earlier = (await getChatHistory(businessId, 20)).filter((m) => m.role === "user").map((m) => String(m.content ?? "")).join("\n"); } catch (e) {
      console.error(`[email_person] biz=${businessId} this conversation could not be read to check ${to}: ${(e as Error)?.message ?? e}`);
      return { ...args, to: "", toName: null, toAsked: to, toProblem: `I could not read this conversation just now to check the address ${to}, so it is not held.` };
    }
  }
  // AN ADDRESS KEPT IN WHAT HE TOLD US TO REMEMBER IS ON FILE TOO (the test lane's night run on stable-38, 10-12, case 121:
  // a tenant sheet's email kept as a remembered note about someone not in his contacts, then "email her" was refused
  // as "not in what you said and not on file"). His own active notes are read for the address, whole; it still waits
  // for his yes like every email.
  let inNotes = "";
  // parse-only: an email address's format, in the recipient Claude passed
  if (EMAIL_RE.test(to) && !addressBacked(to, people, `${said ?? ""}\n${earlier}`)) {
    try {
      const { notes } = await import("../drizzle/schema");
      const db = await getDb();
      if (db) inNotes = (await db.select({ body: notes.body }).from(notes).where(and(eq(notes.businessId, businessId), eq(notes.status, "active")))).map((r) => String(r.body ?? "")).join("\n");
    } catch (e) {
      console.error(`[email_person] biz=${businessId} his notes could not be read to check ${to}: ${(e as Error)?.message ?? e}`);
      return { ...args, to: "", toName: null, toAsked: to, toProblem: `I could not read your notes just now to check the address ${to}, so it is not held.` };
    }
  }
  // AN ADDRESS KEPT AS ONE OF HIS RECORDS' VALUES IS ON FILE TOO (pass 2, N9: the listing broker's address is the listing's own
  // field, leasingCompanyBrokerEmail on #222017, and the email to it was refused as not on file). The value must be the whole
  // address, on a current value of one of his fields; it still waits for his yes like every email.
  let onRecord = false;
  // parse-only: an email address's format, in the recipient Claude passed
  if (EMAIL_RE.test(to) && !addressBacked(to, people, `${said ?? ""}\n${earlier}\n${inNotes}`)) {
    try {
      const { entityAttributeValues } = await import("../drizzle/schema");
      const { sql } = await import("drizzle-orm");
      const db = await getDb();
      if (db) onRecord = (await db.select({ id: entityAttributeValues.id }).from(entityAttributeValues).where(and(eq(entityAttributeValues.businessId, businessId),
        eq(entityAttributeValues.current, true), sql`lower(${entityAttributeValues.valueText}) = ${to.toLowerCase()}`)).limit(1)).length > 0;
      // AN ADDRESS THE TRADE KEEPS TYPED IS ON FILE TOO (0095; the bridge run of 10-22, F7/10: a report's broker address for 282
      // Industrial, a listing's contact email, was refused as not on file). The trade reads its own typed values (addressOnRecord).
      if (!onRecord) onRecord = await (await import("./verticalModule")).addressOnRecordFor(businessId, to);
    } catch (e) {
      console.error(`[email_person] biz=${businessId} his records could not be read to check ${to}: ${(e as Error)?.message ?? e}`);
      return { ...args, to: "", toName: null, toAsked: to, toProblem: `I could not read your records just now to check the address ${to}, so it is not held.` };
    }
  }
  // owner-held: the address guard (an address must be his words or on file); EMAIL_RE is the address's format
  if (EMAIL_RE.test(to) && !onRecord && !addressBacked(to, people, `${said ?? ""}\n${earlier}\n${inNotes}`)) {
    // owner-held: the refusal of that send guard, kept for his word (the sweep of 10-05)
    return { ...args, to: "", toName: null, toProblem: `The address ${to} is not in what you said and not on file.` };
  }
  const { toProblem: _gone, toStanding: _was, toMissing: _none, ...rest } = args;
  // FOUND BY NAME, NOT BY AN ADDRESS HE GAVE: the card says which person this is (the owner's number one, 10-10).
  // Where they stand is the trade's to say, from its own rows; shared code names no trade and adds nothing itself.
  // parse-only: an email address's format, in the recipient Claude passed
  const standing = !EMAIL_RE.test(to) && who.id != null
    ? await (await import("./verticalModule")).contactStandingFor(businessId, who.id)
    : null;
  return { ...rest, to: who.email, toName: who.name, ...(standing ? { toStanding: standing } : {}) };
}

/** The upload ids Claude passed: [12, "#14"], "12, 14", 12. Each once. Pure. */
export function attachIdsOf(v: unknown): number[] {
  // parse-only: a list sent as text is split at its commas; our own "#12" / "file 12" forms
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : v == null ? [] : [v];
  const out: number[] = [];
  for (const x of raw) {
    const n = idOf(String(x ?? "").trim().replace(/^file\s*(id)?\s*/i, "")); // parse-only: our own "file 12" id form
    if (n != null && !out.includes(n)) out.push(n); // parse-only: each id once, in a list of numbers
  }
  return out;
}

/** Resend takes at most 40 MB a message; a little is kept for the email itself. */
const ATTACH_MOST_BYTES = 35 * 1024 * 1024;

/**
 * WHAT GOES WITH IT, SETTLED AT THE HOLD: each id must be one of his uploads with the file itself
 * kept (not only its text), so the card names exactly what the yes attaches. Reads only.
 */
export async function settleAttachments(businessId: number, args: EmailPersonArgs): Promise<EmailPersonArgs> {
  const { attachFiles: _f, attachProblem: _p, ...rest } = args;
  const ids = attachIdsOf(args.attach);
  if (!ids.length) { const { attach: _a, ...none } = rest; return none; }
  const files: Array<{ id: number; fileName: string }> = [];
  const problems: string[] = [];
  let bytes = 0;
  // Every file he named goes: none is dropped for a count (the owner's rule 1, 10-13); the size is what one email can carry.
  for (const id of ids) {
    let doc: { id: number; fileName: string; fileKey?: string | null; fileSize?: number | null } | undefined;
    try { doc = (await getBusinessDocumentOf(businessId, id)) as typeof doc; } catch (e) {
      console.error(`[email_person] biz=${businessId} file #${id} could not be read: ${(e as Error)?.message ?? e}`);
      problems.push(`file #${id} could not be read just now`); continue;
    }
    if (!doc) { problems.push(`#${id} is not one of his files`); continue; }
    if (!doc.fileKey) { problems.push(`only the text of ${doc.fileName} was kept when it came in, so the file itself cannot be attached`); continue; }
    // Rule 4: a file whose size is not on file adds nothing it is not known to weigh.
    if (doc.fileSize != null) bytes += Number(doc.fileSize);
    files.push({ id: doc.id, fileName: doc.fileName });
  }
  if (bytes > ATTACH_MOST_BYTES) problems.push(`the files come to more than 35 MB, more than one email carries`);
  return { ...rest, attach: files.map((f) => f.id), attachFiles: files, ...(problems.length ? { attachProblem: problems.join("; ") } : {}) };
}

registerHoldArgs("email_person", async (businessId, args, said) => settleAttachments(businessId, await settleRecipient(businessId, args as EmailPersonArgs, said)) as Promise<Record<string, unknown>>);
// An attachment that cannot go: nothing is held, and Claude is told which and why.
registerHoldRefusal("email_person", async (_businessId, args) => {
  const why = String((args as EmailPersonArgs).attachProblem ?? "").trim();
  return why ? `Not held: ${why}. Nothing was sent.\n\n${forClaude("read_file with no arguments lists his files with their ids; email_person attach takes those ids.")}` : null;
}, "attachments");
// AN EMAIL WITH NOBODY TO GO TO IS REFUSED, NEVER HELD (the desk, 10-10: "a hold is only ever made for something
// that can be sent"). It was held as "Not ready to send", so he was asked for his yes on an email with no
// address, and it waited on Today until an email with the address replaced it. Claude is told what puts it right.
registerHoldRefusal("email_person", async (_businessId, args) => {
  const a = args as EmailPersonArgs;
  const why = String(a.toProblem ?? "").trim();
  // A "no longer available" message a signing holds has its own path (verticals/realestate/entities/dealSigning.ts) and is left alone.
  if (!why || (args as { letdown?: unknown }).letdown) return null;
  // A LETTER WITH NO ADDRESS IS KEPT AS A DRAFT (the realtor's account, 10-12, #3551: "save the three letters for sending
  // without email addresses on file", and nothing kept them). The desk's word: the rule of stable-29 (a draft kept when a
  // tenant has no contact) carried to letters. Kept on Today with its words; it is not a held send, and nothing can go
  // until there is an address. Several people of a name, an address not his or not on file, and contacts that could not
  // be read are still refused as before.
  if (a.toMissing && String(a.body ?? "").trim()) {
    const who = String(a.toAsked ?? "").trim();
    const subject = String(a.subject ?? "").trim();
    // A DRAFT THAT SAYS ATTACHED CARRIES WHAT IS ATTACHED (the test lane's Flow 5, 10-15: "Attached is the boundary survey"
    // was kept with no file). His uploads settled at the hold (attachFiles, typed ids) are kept on the draft and named on it.
    const files = a.attachFiles ?? [];
    const withFiles = files.length ? `\n\nAttached: ${files.map((f) => f.fileName).join(", ")}.` : "";
    const { createTask } = await import("./taskStore");
    const kept = await createTask(_businessId, {
      title: `Draft, no email yet: ${[subject || "a letter", who ? `to ${who}` : ""].filter(Boolean).join(" ")}`.slice(0, 512),
      // parse-only: our own refusal line, cut at its own "Say" sentence and its full stop
      description: `${subject ? `Subject: ${subject}\n\n` : ""}Its words:\n\n${String(a.body).trim()}${withFiles}\n\nNot sent: ${why.split(". Say")[0].replace(/\.$/, "")}.`,
      status: "pending", priority: null, platform: null, assignedTo: null, recordKind: "emailDraft",
      // The uploads it carries, by their #ids (step 6: a typed list, no longer links in JSON).
      ...(files.length ? { attachedFileIds: files.map((f) => f.id) } : {}),
      // On the deal it is about (pass 2, N9: task #691 was kept with no deal while it was written for deal #399).
      ...(idOf(a.dealId) != null ? { dealId: idOf(a.dealId)! } : {}),
    }).catch((e: unknown) => { console.error(`[email_person] biz=${_businessId} the draft could not be kept: ${(e as Error)?.message ?? e}`); return null; });
    if (!kept?.id) return `I could not keep that letter as a draft just now. Nothing was sent.`;
    // parse-only: our own refusal line, cut at its own "Say" sentence and its full stop
    return `Kept as a draft on Today${who ? `: the letter to ${who}` : ""}, with its words${files.length ? ` and ${files.map((f) => f.fileName).join(", ")} attached` : ""}. Nothing was sent: ${why.split(". Say")[0].replace(/\.$/, "")}.\n\n${forClaude(`once he gives the address, email_person with it, these words and draftId ${kept.id}${files.length ? ` and attach ${JSON.stringify(files.map((f) => f.id))}` : ""} holds it for his yes.`)}`;
  }
  // No note of its own for Claude: the door adds the one note for a refused hold (the test lane, 10-10: two notes
  // pulled apart, "email_person again ... holds it" beside "do not offer this send again").
  return `${why} Nothing is held for your yes and nothing was sent.`;
}, "recipient");
// What he is shown before the yes: who, the subject, every word of it, and what goes with it.
registerHoldNote("email_person", async (_businessId, args) => {
  const a = args as EmailPersonArgs;
  if (a.toProblem) return `Not ready to send: ${a.toProblem}`;
  // Who, and for a person found by name, where they stand: "To Dana Whitlock (dana@...), the tenant on 40 Carrow Lane."
  const named = `${a.toName ? `${a.toName} (${a.to})` : String(a.to ?? "")}${a.toStanding ? `, ${a.toStanding}` : ""}`;
  const attached = a.attachFiles?.length ? `\nAttached: ${a.attachFiles.map((f) => f.fileName).join(", ")}.` : "";
  return `To ${named}. Subject: ${String(a.subject ?? "").trim()}. The whole email:\n${String(a.body ?? "").trim()}${attached}`;
}, { whole: true });

/** How long after it was held an email still waiting for its address is part of the same ask. */
const SAME_ASK_MS = 30 * 60_000;

/**
 * ONE HELD EMAIL PER ASK (Flow 5 bridge, 10-06): "email the OM to Henrike" was held with no address
 * (nobody of that name on file), and "her email is ..." held a second email beside it, with the
 * address. Once an email with an address is held, an email in this conversation still waiting for
 * its address, held at the owner's message before this one (or in this turn), is withdrawn: one
 * such, or, of several, those with the same subject. A "no longer available" message a signing
 * holds has its own path (verticals/realestate/entities/dealSigning.ts) and is left alone. Returns the line for Claude.
 */
export async function replaceAddresslessHold(businessId: number, args: Record<string, unknown>, savedId: number, nowMs = Date.now()): Promise<string | null> {
  const a = args as EmailPersonArgs;
  if (String(a.toProblem ?? "").trim() || !String(a.to ?? "").trim()) return null;
  const db = await getDb();
  if (!db) return null;
  const thread = threadColumn(currentThread());
  const rows = await db.select().from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")))
    .orderBy(desc(aiTasks.id));
  const waiting: Array<{ id: number; at: number; subject: string; who: string }> = [];
  for (const r of rows) {
    if (r.id === savedId) continue;
    const step = heldStepOf(r.payload);
    if (!step || step.tool !== "email_person" || step.thread !== thread) continue;
    if (String(step.args.to ?? "").trim() || !String(step.args.toProblem ?? "").trim() || step.args.letdown) continue;
    if (step.heldAt == null) continue; // Rule 4: when it was held is not on file: left out, never dated by the task's making
    const at = new Date(step.heldAt).getTime();
    if (at < nowMs - SAME_ASK_MS) continue;
    // Held at his message before this one, or in this turn: at most one message of his since.
    const since = await db.select({ at: chatMessages.createdAt }).from(chatMessages).where(and(
      eq(chatMessages.businessId, businessId), eq(chatMessages.role, "user"), gt(chatMessages.createdAt, new Date(at)),
      thread === null ? isNull(chatMessages.threadId) : eq(chatMessages.threadId, thread),
    ));
    if (since.length > 1) continue;
    waiting.push({ id: r.id, at, subject: String(step.args.subject ?? "").trim(), who: String(step.args.toAsked ?? "").trim() });
  }
  const subject = String(a.subject ?? "");
  const gone = waiting.length === 1 ? waiting : waiting.filter((w) => !!subject && namedExactly([w], (x) => x.subject, subject).length > 0);
  if (!gone.length) return null;
  // Said as withdrawn only when the mark landed (G8b).
  const withdrawn: typeof gone = [];
  const stillWaiting: typeof gone = [];
  for (const w of gone) (await closeHeldStep(w.id, "rejected", `Replaced by the email held with the address (#${savedId}).`) ? withdrawn : stillWaiting).push(w);
  console.log(`[email_person] biz=${businessId} held #${savedId} with the address; withdrew the one waiting for it: ${withdrawn.map((w) => `#${w.id}`).join(", ") || "none"}${stillWaiting.length ? `; NOT withdrawn: ${stillWaiting.map((w) => `#${w.id}`).join(", ")}` : ""}`);
  const named = (ws: typeof gone) => ws.map((w) => `#${w.id}${w.who ? ` (to ${w.who}, no address)` : ""}`).join(", ");
  return forClaude([
    withdrawn.length ? `the email held earlier with no address, ${named(withdrawn)}, is withdrawn: #${savedId} is the one email for this ask, with the address on it.` : "",
    stillWaiting.length ? `the email held earlier with no address, ${named(stillWaiting)}, could NOT be withdrawn just now and is still waiting beside #${savedId}; tell him so, and that he can set it aside on Today.` : "",
    "Nothing was sent.",
  ].filter(Boolean).join(" "));
}
registerHoldSaved("email_person", async (businessId, args, savedId) => {
  await foldDraftInto(businessId, args as EmailPersonArgs, savedId);
  return replaceAddresslessHold(businessId, args, savedId);
});

/**
 * THE SAME LETTER IS ONE THING ON TODAY (the test lane on 964e0a0e, 10-12): a letter kept as "Draft, no email yet" when
 * nobody had an address stayed beside the email holding the same words once the address was found, so his Today showed
 * it twice. Once an email with an address is held, a pending draft of the same words is folded into it: status merged
 * (as the task merge keeps a duplicate: never done, never deleted, its words kept). Nothing else is touched.
 */
export async function foldDraftInto(businessId: number, a: EmailPersonArgs, savedId: number): Promise<number[]> {
  // The draft is the one Claude names by id (draftId, given back when the draft was kept); its words are never compared.
  const draftId = idOf(a.draftId);
  if (!String(a.to ?? "").trim() || a.toProblem || draftId == null) return [];
  const db = await getDb();
  if (!db) return [];
  const { tasks } = await import("../drizzle/schema");
  // Only a kept draft is folded: the row's typed kind (registerHoldRefusal above sets it), never its title.
  const same = await db.select({ id: tasks.id, description: tasks.description }).from(tasks)
    .where(and(eq(tasks.businessId, businessId), eq(tasks.status, "pending"), eq(tasks.id, draftId), eq(tasks.recordKind, "emailDraft"), isNull(tasks.removedAt)));
  // Only the drafts whose fold was written are given back as folded; one that could not be is logged and stays a draft (G8b).
  // Folded into a held send (not a task, so no task #id to point at): merged, with its note, as ONE change through the
  // task's store (op "merge").
  const { TASK_STORE } = await import("./taskStore");
  const folded: number[] = [];
  for (const d of same) {
    const ok = await TASK_STORE.update(businessId, d.id, { status: "merged", description: `${d.description ?? ""}\n\nFolded into the email held for your yes (#${savedId}), to ${String(a.to).trim()}.` }, { domain: true, op: "merge" })
      .then((w) => (w.ok ? true : backgroundWriteFailed(`folding draft #${d.id} into email #${savedId}`, new Error(w.refused))), (e: unknown) => backgroundWriteFailed(`folding draft #${d.id} into email #${savedId}`, e));
    if (ok) folded.push(d.id);
  }
  return folded;
}

export async function execEmailPerson(biz: Biz, args: EmailPersonArgs, /** His yes, typed (sendDoor.ts). */ approval: SendApproval): Promise<string> {
  // Settled at the hold as not sendable (nobody of that name, several, or an address nobody gave).
  if (typeof args.toProblem === "string" && args.toProblem.trim()) return `${args.toProblem.trim()} Nothing was sent.`;
  const subject = (args.subject ?? "").trim();
  const body = (args.body ?? "").trim();
  if (!body) return "Nothing to send: the email has no words yet. Nothing was sent.";
  if (!subject) return "The email needs a subject line. Nothing was sent.";

  // Unreadable at the yes: not sent, and said (the build lane's sweep, 10-10).
  let people: Person[];
  try { people = await contactsRead<Person>(biz.id); } catch (e) {
    logContactsNotRead("email_person", biz.id, e);
    return `${contactsNotRead("who it goes to could not be checked")} Nothing was sent.`;
  }
  const who = recipientFor(args.to ?? "", people as Person[], args.contactId);
  if (!who.ok) return `${who.why} Nothing was sent.`;

  // His uploads go as the files themselves, read from storage, each his (scoped by his id); one that
  // cannot be read stops the send, so an email he approved with a file never goes without it.
  if (String(args.attachProblem ?? "").trim()) return `${String(args.attachProblem).trim()}. Nothing was sent.`;
  const attachments: Array<{ filename: string; content: Buffer }> = [];
  for (const id of attachIdsOf(args.attach)) {
    let doc: { fileName: string; fileKey?: string | null } | undefined;
    try { doc = (await getBusinessDocumentOf(biz.id, id)) as typeof doc; } catch (e) {
      console.error(`[email_person] biz=${biz.id} file #${id} could not be read: ${(e as Error)?.message ?? e}`);
      return `File #${id} could not be read just now, so the email was not sent. Nothing went out.`;
    }
    if (!doc?.fileKey) return `${doc ? doc.fileName : `File #${id}`} could not be attached: ${doc ? "only its text was kept" : "it is not one of his files"}. Nothing was sent.`;
    try {
      const { storageGetBytes } = await import("./storage");
      attachments.push({ filename: doc.fileName, content: await storageGetBytes(doc.fileKey) });
    } catch (e) {
      console.error(`[email_person] biz=${biz.id} file #${id} could not be read from storage:`, (e as Error)?.message);
      return `${doc.fileName} could not be read from storage just now, so the email was not sent. Nothing went out.`;
    }
  }

  const replyTo = (biz.email ?? "").trim() || undefined;
  // THE ONE SEND DOOR (sendDoor.ts), on his yes: an address that asked not to be emailed is left out there, read through
  // the contact's store, whoever it is.
  const sent = await sendToContacts(biz as never, {
    approval, channel: "email", to: [{ to: who.email, name: who.name, contactId: who.id ?? null }],
    compose: { subject, text: () => body, ...(attachments.length ? { attachments } : {}) },
    ...(replyTo ? { replyTo } : {}),
    ...(attachments.length ? { emailOccasion: `attached ${attachIdsOf(args.attach).join(",")}` } : {}),
  });
  const named = who.name ? `${who.name} (${who.email})` : who.email;
  if (sent.refused) return sent.refused;
  if (sent.notConfigured) return `I could not send it to ${named}: email cannot be sent just now, for a reason on our side. Nothing went out.`;
  const t = sent.tries[0];
  const r = { success: !!t?.success, skipped: t?.skipped, error: t?.error };
  const withFiles = attachments.length ? `, with ${attachments.map((x) => x.filename).join(", ")} attached` : "";
  // Held by the duplicate check: the reason is the whole of it ("it may or may not have gone"), with no "nothing went out" after it (Bug 169).
  if (!r.success && r.skipped) return `Not sent to ${named} now. ${r.error ?? "The same message was tried before."}`;
  if (!r.success) return `I could not send it to ${named}: ${r.error ?? "the mail service refused it"}. Nothing went out.`;

  await logDone(biz.id, { what: `Emailed ${named}: "${subject}"${withFiles}`, who: "crew", kind: "send" });
  await insertFeedItem({
    businessId: biz.id, feedType: "task_update", agentType: "marketer",
    content: `📧 Emailed ${named}: "${subject}"${withFiles}.`,
    metadata: {},
  } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return `Sent to ${named}: "${subject}"${withFiles}.${replyTo ? ` Replies go to ${replyTo}.` : ""}`;
}

// What a held email IS, for its card's title: "An email to Lisbet Okoro", never the tool's name (the desk, 10-10).
registerHeldTitle("email_person", (args) => {
  const a = args as EmailPersonArgs;
  const who = String(a.toName ?? "").trim() || String(a.to ?? "").trim() || String(a.toAsked ?? "").trim();
  // WHO AND WHAT (the test lane's night run on stable-38, 10-12: two emails held to one address both read "An email to
  // dockteam@..."). Its subject beside who it goes to, when it has one.
  const subject = String(a.subject ?? "").replace(/\s+/g, " ").trim(); // parse-only: collapses whitespace for a title
  const about = subject ? `: "${subject.length > 60 ? `${subject.slice(0, 60).trimEnd()}...` : subject}"` : "";
  return who ? `An email to ${who}${about}` : `An email${about}`;
});
