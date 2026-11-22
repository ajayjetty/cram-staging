/**
 * A TEXT TO ONE EXISTING CUSTOMER (New feature 92; the owner, 10-04: existing customers only, one
 * person at a time, never new people, never a campaign or a blast).
 *
 *   text_customer   one contact from his list, named as on file (or by id), his own words, signed
 *                   with the business name, "Reply STOP to opt out" on the first text to that
 *                   person. Band 3: held for his yes like every send; what is held is shown whole.
 *                   Refused, and said before the yes: someone not in his contacts, a name that is
 *                   several contacts, a contact with no phone, a contact who asked for no texts,
 *                   more than one person, words he did not say.
 *   the number      our one number (TWILIO_PHONE_NUMBER). A customer text goes only where
 *                   CUSTOMER_TEXT_LIVE is on; off (the default), his yes sends nothing and he is
 *                   told it could not go, and our team is told why.
 *   replies         a text to our number from a phone a business texted (the newest one that did)
 *                   lands in that business's chat, never on a review wall (routeCustomerReply).
 *   STOP            our own, per business: "STOP" from that phone turns texts off for that contact
 *                   of that business only, and no text of theirs goes to it again.
 *
 * Which phones each business texted is kept in textedPhones, one row a business and phone (g10c);
 * the old "Customer texts" task rows are kept as they were. Shared code: no trade's words here.
 */
import { namedExactly } from "./resolver";
import { backgroundWriteFailed } from "./notRead";
import { and, desc, eq, gte, isNotNull } from "drizzle-orm";
import { customers, textedPhones } from "../drizzle/schema";
import { getBusinessById, getCustomersByBusinessId, getDb, insertChatMessage, insertFeedItem } from "./db";
import { outsideScope } from "./tenant";
import { registerHoldNote, registerHoldRefusal } from "./holdNotes";
import { contactsForSending, everyContactRow, logOptOutsNotRead, OPT_OUTS_NOT_READ } from "./optOuts";

const STOP_LINE = "Reply STOP to opt out.";
const REPLY_DAYS = 30;

type Biz = { id: number; name: string };
type Contact = { id: number; name: string; phone?: string | null; optInSms?: boolean };
export type TextArgs = { to?: unknown; contactId?: unknown; message?: unknown };

/** A phone as ten digits and a country code: "+1 (650) 555-0101" and "6505550101" are one. Pure. */
export function phoneKey(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, ""); // parse-only: phone digits
  return d.length === 10 ? `1${d}` : d;
}

/** Is a text a stop word, as carriers read them? A format, not his meaning. Pure. */
// carrier-keyword: the exact opt-out words carriers define; they must work with no model (the owner's ruling on A4)
export const isStop = (body: string): boolean => /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*[.!]?\s*$/i.test(body);

export function isLive(): boolean {
  return ["on", "1", "true"].includes((process.env.CUSTOMER_TEXT_LIVE ?? "").trim().toLowerCase()); // parse-only: env flag
}

/** The one contact a text goes to, or why it cannot go. Pure. */
export function pickContact(contacts: Contact[], args: TextArgs): { contact: Contact } | { why: string } {
  if (Array.isArray(args.to) || Array.isArray(args.contactId)) return { why: "a text goes to one person at a time" };
  const id = Number(String(args.contactId ?? "").replace(/^#/, "").trim()); // parse-only: our own #id
  const named = String(args.to ?? ""); // the whole name, compared exactly as stored (item 2.8)
  let hits: Contact[] = [];
  if (Number.isInteger(id) && id > 0) hits = contacts.filter((c) => c.id === id);
  // The contact's id only (G3.15, rule 4): a whole name on file is listed back with its #id, never texted for the name.
  else if (named) {
    // parse-only: names on file shown as candidates with their #ids; nothing is sent to a name
    const same = namedExactly(contacts, (c) => c.name, named);
    if (same.length) return { why: `${same.length === 1 ? `${same[0].name} is in your contacts` : `${same.length} contacts are called ${String(args.to)}`} (${same.map((h) => `#${h.id}${h.phone ? `, phone ending ${phoneKey(h.phone).slice(-4)}` : ", no phone on file"}`).join("; ")}): pass contactId for the one meant` };
  }
  if (!hits.length) return { why: named ? `${String(args.to)} is not in your contacts, and a text goes only to someone already in them` : "no one was named (text_customer takes contactId, or to with the whole name as on file)" };
  // Told apart by what he knows them by, never a record number (the h2e round, 10-04).
  if (hits.length > 1) return { why: `${hits.length} contacts are called ${String(args.to)} (${hits.map((h) => (h.phone ? `phone ending ${phoneKey(h.phone).slice(-4)}` : "no phone on file")).join(", ")}): say which one` };
  const c = hits[0];
  if (!c.phone || phoneKey(c.phone).length < 11) return { why: `${c.name} has no phone number on file` };
  if (c.optInSms === false) return { why: `${c.name} asked not to get texts from you` };
  return { contact: c };
}

/**
 * NEVER A BLAST (the owner's rule, New feature 92; the h2e round, 10-04). A text goes to one of his
 * own customers at a time. Every path that would text more than one person refuses with this line,
 * decided by how many people it would reach, never by his words.
 */
export const ONE_TEXT_AT_A_TIME = "Texts go one person at a time; for many people, use an email campaign.";

/** True when a text would reach more than one person, and so must not go. Pure. */
export const tooManyToText = (people: number): boolean => people > 1;

/** The text as it goes: signed with the business, the stop line on a first text. Pure. */
export function textBody(business: string, message: string, first: boolean): string {
  return `Hi, this is ${business}. ${message.trim()}${first ? ` ${STOP_LINE}` : ""}`;
}

// ── Which phones this business texted (textedPhones, one typed row a business and phone; g10c) ──

/** This business's last text to the phone is now. */
async function noteTexted(businessId: number, phone: string): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const at = new Date();
  await db.insert(textedPhones).values({ businessId, phoneKey: phoneKey(phone), lastTextedAt: at })
    .onConflictDoUpdate({ target: [textedPhones.businessId, textedPhones.phoneKey], set: { lastTextedAt: at } });
}

/** Has this business texted this phone before? A failed read throws. */
async function textedBefore(businessId: number, phone: string): Promise<boolean> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const [row] = await db.select({ id: textedPhones.id }).from(textedPhones)
    .where(and(eq(textedPhones.businessId, businessId), eq(textedPhones.phoneKey, phoneKey(phone)))).limit(1);
  return !!row;
}

// ── text_customer ─────────────────────────────────────────────────────────────────

/** What is held, shown whole before his yes: who, the number and every word, or why it cannot go. */
export async function textHoldNote(businessId: number, args: Record<string, unknown>, said?: string): Promise<string> {
  let biz: { name?: string } | null;
  try { biz = (await getBusinessById(businessId)) as { name?: string } | null; }
  catch (e) { console.error(`[customer text] biz=${businessId}: the business name could not be read for a held text: ${(e as Error)?.message}`); return "This text cannot go just now: your business name, which the text opens with, could not be read."; }
  let contacts: Contact[];
  try { contacts = (await contactsForSending(businessId)) as Contact[]; }
  catch (e) { logOptOutsNotRead("a text held for his yes", businessId, e); return `This text cannot go just now: ${OPT_OUTS_NOT_READ}.`; }
  const message = String(args.message ?? "").trim();
  const picked = pickContact(contacts, args);
  if ("why" in picked) return `This text cannot go: ${picked.why}.`;
  if (!message) return "This text cannot go: it has no words.";
  // Whether this is the first text decides the opening and the stop line: unread, the text is refused, never guessed.
  let first: boolean;
  try { first = !(await textedBefore(businessId, picked.contact.phone!)); }
  catch (e) { console.error(`[customer text] biz=${businessId}: whether they were texted before could not be read: ${(e as Error)?.message}`); return "This text cannot go just now: whether you have texted them before could not be read."; }
  return `Text to ${picked.contact.name} (${picked.contact.phone}): "${textBody(biz?.name ?? "your business", message, first)}"`;
}

export type Texter = (to: string, body: string, businessId: number) => Promise<{ success: boolean; error?: string; ourSide?: string; sid?: string; skipped?: boolean; already?: boolean }>;
let texter: Texter | null = null;
/** The test's stand-in, when one is set. */
export function customerTexterForTests(): Texter | null { return texter; }
/** Tests only: put a stand-in in place of the text provider (null takes it away). Nothing in the app calls this. */
export function setCustomerTexterForTests(t: Texter | null): void { texter = t; }

/** On his yes. Every refusal is said; nothing is reported as sent that did not go. */
export async function execTextCustomer(biz: Biz, args: TextArgs, said: string): Promise<{ text: string; sent: boolean }> {
  const message = String(args.message ?? "").trim();
  if (!message) return { text: "What should the text say? Nothing was sent.", sent: false };
  // Whether they asked not to get texts is on their row: a failed read of it refuses (the desk, 10-10).
  let contacts: Contact[];
  try { contacts = (await contactsForSending(biz.id)) as Contact[]; }
  catch (e) { logOptOutsNotRead("a text to a customer", biz.id, e); return { text: `Not sent: ${OPT_OUTS_NOT_READ}. Nothing went out.`, sent: false }; }
  const picked = pickContact(contacts, args);
  if ("why" in picked) return { text: `Not sent: ${picked.why}.`, sent: false };
  const c = picked.contact;
  if (!isLive()) {
    const { tellTeamCannotSend, cannotSendWords } = await import("./sendTrouble");
    const told = await tellTeamCannotSend("customer-text-off", "A yes to text a customer sent nothing: CUSTOMER_TEXT_LIVE is off on this server.", biz.id);
    return { text: `The text to ${c.name} could not be sent just now, ${cannotSendWords(told, "nothing went out")}.`, sent: false };
  }
  let first: boolean;
  try { first = !(await textedBefore(biz.id, c.phone!)); }
  catch (e) { console.error(`[customer text] biz=${biz.id}: whether they were texted before could not be read: ${(e as Error)?.message}`); return { text: `Not sent: whether you have texted ${c.name} before could not be read just now. Nothing went out.`, sent: false }; }
  const body = textBody(biz.name, message, first);
  // THE ONE SEND DOOR (sendDoor.ts), on his sentence: their "no" is read again there, through the contact's store.
  const { sendToContacts } = await import("./sendDoor");
  const sent = await sendToContacts(biz, { approval: { by: "said", said }, channel: "sms", to: [{ to: c.phone!, name: c.name, contactId: c.id ?? null }], compose: { text: () => body } });
  if (sent.refused) return { text: sent.refused, sent: false };
  if (sent.notConfigured) return { text: `The text to ${c.name} did not go: it could not be sent just now, for a reason on our side.`, sent: false };
  const r = sent.tries[0];
  if (!r?.success) return { text: `The text to ${c.name} did not go: ${r?.error && !r.ourSide ? r.error : "it could not be sent just now, for a reason on our side"}.`, sent: false };
  await noteTexted(biz.id, c.phone!).catch((e) => console.warn(`[customer text] biz=${biz.id} the phone could not be kept for replies: ${(e as Error)?.message}`));
  return { text: `Texted ${c.name} (${c.phone}): "${body}"`, sent: true };
}

// ── Replies and STOP ──────────────────────────────────────────────────────────────

/** The business that most recently texted this phone, within thirty days. Across accounts on purpose: it decides whose reply this is. */
export async function businessThatTexted(phone: string, now = Date.now()): Promise<number | null> {
  const key = phoneKey(phone);
  if (key.length < 11) return null;
  return outsideScope(async () => {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    const [row] = await db.select({ businessId: textedPhones.businessId }).from(textedPhones)
      .where(and(eq(textedPhones.phoneKey, key), gte(textedPhones.lastTextedAt, new Date(now - REPLY_DAYS * 86_400_000))))
      .orderBy(desc(textedPhones.lastTextedAt)).limit(1);
    return row?.businessId ?? null;
  });
}

/**
 * A text to our number: when a business texted this phone, it is that business's (its chat, or
 * its STOP). True when claimed; false leaves it to the next reader (the review wall).
 */
export async function routeCustomerReply(msg: { from: string; body: string }): Promise<boolean> {
  const key = phoneKey(msg.from);
  const businessId = await businessThatTexted(msg.from).catch((e) => {
    // Whose reply this is could not be read. Said in our log, with whether it was a STOP, so a lost one can be found.
    console.error(`[customer text] a reply from the number ending ${key.slice(-4)} could not be matched to a business${isStop(msg.body) ? "; it was a STOP and was NOT RECORDED" : ""}: ${(e as Error)?.message ?? String(e)}`);
    return null;
  });
  if (!businessId) return false;
  // A STOP is written to their own row, so the read of the rows is not softened: a failed one is
  // never "no contact has this number" (the desk, 10-10).
  // Every row is read, those he took off his list included: a STOP from someone no longer on it is
  // written on their row too, so it is still theirs if they are added again.
  let every: Array<Contact & { deletedAt?: Date | null }> | null = null, readFault = "";
  try { every = (await everyContactRow(businessId)) as Array<Contact & { deletedAt?: Date | null }>; } catch (e) { readFault = (e as Error)?.message ?? String(e); }
  const contacts = every?.filter((c) => !c.deletedAt) ?? null;
  const who = contacts?.find((c) => phoneKey(c.phone) === key);
  const name = who?.name ?? `the number ending ${key.slice(-4)}`;
  if (isStop(msg.body)) {
    // This business only: another business that texts this person is not touched.
    let recorded = 0, fault = readFault;
    if (every) {
      try {
        const mine = every.filter((x) => phoneKey(x.phone) === key);
        const { changeContact } = await import("./contacts");
        await outsideScope(async () => {
          // Through the contact's store (G3.4): this business's contact only, the "no" logged with the day it was said.
          for (const c of mine) { await changeContact(businessId, c.id, { optInSms: false }, { op: "stop_texts", said: "replied STOP" }); recorded++; }
        });
      } catch (e) { fault = (e as Error)?.message ?? String(e); }
    }
    // He is told only what is true: that texts to them are off when it was written, and that it was not when it was not.
    if (fault) {
      await insertFeedItem({ businessId, feedType: "task_update", agentType: "system", content: `${name} replied STOP, and it could not be recorded just now. Their contact still shows texts as allowed: turn texts off on it before anything else is sent to them.`, metadata: { kind: "customer_text_stop_not_recorded" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
      console.error(`[customer text] biz=${businessId} STOP from the number ending ${key.slice(-4)} was NOT RECORDED: ${fault}`);
      return true;
    }
    if (!recorded) console.warn(`[customer text] biz=${businessId} STOP from the number ending ${key.slice(-4)}: no contact on the list has it, so no row was written`);
    await insertFeedItem({ businessId, feedType: "task_update", agentType: "system", content: `${name} replied STOP: no more texts go to them from you.`, metadata: { kind: "customer_text_stop" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
    console.log(`[customer text] biz=${businessId} STOP from a contact; texts to them are off for this business`);
    return true;
  }
  if (readFault) console.warn(`[customer text] biz=${businessId} a reply came in and his contacts could not be read, so it is shown by its number: ${readFault}`);
  const line = `Text from ${name}: ${msg.body.trim()}`;
  // Kept, so his Today can offer "Text <name> back" until he answers (Improvement 128).
  await outsideScope(async () => {
    const db = await getDb();
    if (!db) throw new Error("Database not available");
    await db.update(textedPhones).set({ lastRepliedAt: new Date() } as never)
      .where(and(eq(textedPhones.businessId, businessId), eq(textedPhones.phoneKey, key)));
  }).catch((e) => console.error(`[customer text] biz=${businessId} the reply from the number ending ${key.slice(-4)} was not kept for Today: ${(e as Error)?.message ?? String(e)}`));
  await insertChatMessage({ businessId, role: "assistant", content: line, metadata: { kind: "customer_text_reply" } } as never).catch((e) => backgroundWriteFailed("the customer's text shown in his conversation", e));
  await insertFeedItem({ businessId, feedType: "assistant_message", agentType: "system", content: line, metadata: { kind: "customer_text_reply" } } as never).catch((e) => backgroundWriteFailed("the note to his feed", e));
  return true;
}

// What is held is shown whole before his yes: who, the number and every word, or why it cannot go.
registerHoldNote("text_customer", textHoldNote, { whole: true });
/**
 * A TEXT THAT CANNOT GO IS REFUSED, NEVER HELD (the desk, 10-10, from the test lane's run of the opt-out piece):
 * the reason it could not go (not a contact, no number, asked for no texts, the opt-outs unreadable, no words)
 * was the hold's own note, so he was asked for his yes on a text that could not go, and it waited on Today. A
 * hold is only ever made for something that can be sent. The reason is the note's own first words.
 */
export async function textCannotGo(businessId: number, args: Record<string, unknown>, said?: string): Promise<string | null> {
  const note = await textHoldNote(businessId, args, said);
  return note.startsWith("This text cannot go") ? `${note} Nothing is held for your yes and nothing was sent.` : null;
}
registerHoldRefusal("text_customer", textCannotGo);

/** The customers who texted back after his last text to them, by name (Improvement 128). A failed read throws. */
export async function textsWaitingFor(businessId: number): Promise<string[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select({ phoneKey: textedPhones.phoneKey, lastTextedAt: textedPhones.lastTextedAt, lastRepliedAt: textedPhones.lastRepliedAt }).from(textedPhones)
    .where(and(eq(textedPhones.businessId, businessId), isNotNull(textedPhones.lastRepliedAt)));
  const waiting = rows.filter((r) => r.lastRepliedAt! > r.lastTextedAt);
  if (!waiting.length) return [];
  const contacts = (await getCustomersByBusinessId(businessId)) as Contact[];
  return waiting.map((r) => contacts.find((c) => phoneKey(c.phone) === r.phoneKey)?.name ?? `the number ending ${r.phoneKey.slice(-4)}`);
}
