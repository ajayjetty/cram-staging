/**
 * A PERSON NAMED IN A SENTENCE, MATCHED TO HIS RECORDS (10-18; the rule deals' party add uses, dealOps.ts personOf, made one
 * for every kind that takes a person: a lead's person, its company and its referrer, the person an item between the parties is
 * with, a closing step's person, a follow-up's client, a repair's vendor, a team member, a prospect on a vacancy).
 *
 * The match is the contact contract's own (contacts.ts holderOf): an email or a number on file decides; else the WHOLE name,
 * exactly as stored (resolver.ts namedExactly, item 2.8); several of that name, or one with another email or number on file, is a
 * question (nothing written); nobody of that name is a new contact, made through the contact contract's create
 * (contacts.ts addContactWritten). No word of a name is read for its meaning.
 */
import { z } from "zod";
import { and, eq, inArray, isNull, or, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { customers } from "../drizzle/schema";
import { getDb } from "./db";
import { addContactWritten, holderOf } from "./contacts";
import { lineKey } from "./phoneFormat";
import { ENV } from "./_core/env";
import { forClaude } from "./whichOne";
import { namedExactly } from "./resolver";

export type Person = { name: string; email?: string; phone?: string; company?: string; samePerson?: boolean };

/** A person as a form takes them: their name exactly as said, their email and number as said, his word on who they are. */
export const PERSON = z.object({
  name: z.string().trim().min(1).max(200).describe("Their name, EXACTLY as he said it."),
  email: z.string().trim().max(320).optional().describe("Their email, as said."),
  phone: z.string().trim().max(40).optional().describe("Their number, as said."),
  samePerson: z.boolean().optional().describe("Only on his word: true when he says they are the one of that name on file, false when someone new."),
}).strict();

/**
 * A COARSE KEY THAT ONLY NARROWS THE ROWS READ (the whole-account reads, 10-23): a value lowercased, with only its printable ASCII
 * kept, and of that the letters i and k left out too (the two letters a character outside ASCII can lowercase to, the dotted capital
 * I and the Kelvin sign). Two emails the rule calls one (case and spacing aside) always have one coarse key,
 * in any database's locale and encoding, so the rows read hold every one the rule could pick; the rule itself is still compared on
 * them, whole. Never decides anything. Written as the indexes of migration 0137 write it, so the database uses them.
 */
// parse-only: printable ASCII kept, i and k left out, to narrow a read; the compare is the rule's own
const coarseOf = (lowered: string) => lowered.replace(/[^!-hjl-~]/g, "");
export const coarseSql = (col: SQLWrapper) => sql`regexp_replace(lower(${col}), '[^!-hjl-~]', '', 'g')`;
/** The digits of a number as kept (a number's own digits, to narrow a read). */
const digitsSql = (v: SQLWrapper | SQL) => sql`regexp_replace(coalesce(${v}, ''), '[^0-9]', '', 'g')`;

/**
 * THE ROWS A NUMBER COULD BE ON (wider than holderOf, never narrower): a number kept whose digits are the line's key or that key
 * without its leading 1 (lineKey is one of those of a number's own digits), or the number's own digits; a number given with no
 * digits, one that holds it as given. Over its own number and each of its other numbers.
 */
function numberNarrowed(phone: string): SQL {
  // parse-only: the digits of the number given
  const key = lineKey(phone, ENV.twilioPhoneNumber), digits = phone.replace(/[^0-9]/g, "");
  const keys = Array.from(new Set([key, key.startsWith("1") ? key.slice(1) : "", digits].filter(Boolean)));
  const one = (n: SQL) => (keys.length ? sql`${digitsSql(n)} = any(${sql.param(keys)}::text[])` : sql`strpos(coalesce(${n}, ''), ${phone}) > 0`);
  return or(one(sql`${customers.phone}`), sql`(${customers.otherPhones} is not null and exists (select 1 from unnest(${customers.otherPhones}) as o(n) where ${one(sql`o.n`)}))`) as SQL;
}

/**
 * THE CONTACTS A PERSON COULD BE (the read in front of matchPerson; RC1, the whole-account reads, 10-23): his contacts on the list
 * (not taken off, not merged away) that could hold the email given, a number given, or the whole name given, read in SQL (the
 * indexes of migration 0137). Every condition is wider than the rule's own compare, so every contact matchPerson or numberAdded could
 * pick is among them; the rule is matchPerson's, on these rows. In the order the table holds them (ctid), the order the whole read
 * had: the rule takes the first of two holding one email or number, so the same one is picked. Nothing is written.
 */
export async function personRows(businessId: number, p: Person) {
  const db = await getDb();
  if (!db) return null;
  const email = (p.email ?? "").trim().toLowerCase(), phone = (p.phone ?? "").trim();
  // The whole name, exactly as stored (item 2.8): the same compare as resolver.ts namedExactly, in SQL.
  const could: SQL[] = [eq(customers.name, p.name)];
  if (email) could.push(sql`${coarseSql(customers.email)} = ${coarseOf(email)}`);
  if (phone) could.push(numberNarrowed(phone));
  return db.select({ id: customers.id, name: customers.name, email: customers.email, phone: customers.phone, otherPhones: customers.otherPhones, company: customers.company, keptApartFrom: customers.keptApartFrom })
    .from(customers).where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt), isNull(customers.mergedIntoId), or(...could))).orderBy(sql`"customers".ctid`);
}

type Row = { id: number; name: string; email?: string | null; phone?: string | null; otherPhones?: string[] | null; company?: string | null; keptApartFrom?: number[] | null };
export type Matched<T extends Row> = { one: T; /** A number given that this contact does not hold yet: added to it, and said (RC1). */ newNumber?: string } | { several: T[] } | { differs: T } | { none: true };

/**
 * THE CONTACT IDENTITY RULE, THE ONE FUNCTION (identity.ts; the owner 10-23, his corrected rule): who of a list a person is. Pure.
 *  - THE SAME EMAIL IS THE SAME CONTACT. A number given that it does not hold is added to it as another number (newNumber), said,
 *    never dropped.
 *    Two contacts of one email he said are two (keptApartFrom) stay two: the number given says which of them it is.
 *  - With no email on file for the one given, THE SAME NUMBER IS THE SAME CONTACT (its own number or one of its other numbers);
 *    one holding the number whose email on file is another than the one given is a question (differs).
 *  - A NAME ALONE IS NEVER THE SAME CONTACT WITHOUT HIS WORD: one of that whole name (exactly as stored, resolver.ts namedExactly; and
 *    its company, when both name one), with nothing to match it by, is a question (differs); several of the name are a question (several);
 *    samePerson true is his word that it is the one, false that it is someone new.
 */
export function matchPerson<T extends Row>(list: T[], p: Person): Matched<T> {
  const email = (p.email ?? "").trim().toLowerCase(), phone = (p.phone ?? "").trim();
  const byEmail = email ? holderOf(list, { email })?.by : undefined;
  if (byEmail) {
    // TWO CONTACTS OF ONE EMAIL HE KEPT APART (keptApartFrom, his word): the number given decides which of the pair it is.
    const byNumber = phone ? holderOf(list, { phone })?.by : undefined;
    if (byNumber && byNumber.id !== byEmail.id && keptApart(byEmail, byNumber)) return { one: byNumber };
    return { one: byEmail, ...(phone && !holderOf([byEmail], { phone }) ? { newNumber: phone } : {}) };
  }
  const byPhone = phone ? holderOf(list, { phone })?.by : undefined;
  if (byPhone) return email && (byPhone.email ?? "").trim() && p.samePerson !== true ? { differs: byPhone } : { one: byPhone };
  if (p.samePerson === false) return { none: true };
  const company = p.company ?? "";
  const named = namedExactly(list, (c) => c.name, p.name).filter((c) => !company || !(c.company ?? "") || namedExactly([c], (x) => x.company, company).length > 0);
  if (!named.length) return { none: true };
  if (named.length > 1) return { several: named };
  return p.samePerson === true ? { one: named[0] } : { differs: named[0] };
}

/** Two contacts he said are not one (either names the other in keptApartFrom). Pure. */
export const keptApart = (a: { id: number; keptApartFrom?: number[] | null }, b: { id: number; keptApartFrom?: number[] | null }): boolean =>
  (a.keptApartFrom ?? []).indexOf(b.id) >= 0 || (b.keptApartFrom ?? []).indexOf(a.id) >= 0;

const detail = (c: Row) => [c.email, c.phone].filter(Boolean).join(", ") || "no email or phone on file";

/** The question a match that is not one asks, with the ids to call again with. Pure. */
export function askOf<T extends Row>(m: { several: T[] } | { differs: T }, what: string, again: string, idField: string): string {
  if ("several" in m) {
    const named = m.several;
    return `You have ${named.length} ${what} named ${named[0].name}: ${named.map(detail).join("; ")}. Which one? Nothing was changed.\n\n${forClaude(`${again} with ${idField} (${named.map((c) => `#${c.id}`).join(", ")}, in that order), or with the email or number he gives.`)}`;
  }
  const c = m.differs;
  return `There is already a ${c.name} on file (${detail(c)}). Is this the same person? Nothing was changed.\n\n${forClaude(`${again} with ${idField} ${c.id} is the ${c.name} on file; the person with samePerson false is someone new.`)}`;
}

/**
 * WHO A PERSON NAMED HERE IS AMONG HIS CONTACTS: the contact matched, or a new contact made through the contact contract
 * (`create` false: none is a question too); a question when the match is not one. Nothing is written for a question.
 */
export async function personOf(businessId: number, p: Person, said: string, opts: { again: string; idField: string; create?: boolean; tags?: string[] }): Promise<{ id: number; name: string; made: boolean; /** What was added to them, said (a number). */ note?: string } | { ask: string }> {
  const onList = await personRows(businessId, p);
  if (!onList) return { ask: "Your contacts could not be read just now, so nobody was matched. Nothing was changed." };
  const m = matchPerson(onList, p);
  if ("one" in m) {
    // A NUMBER GIVEN THAT THEIR EMAIL'S CONTACT DOES NOT HOLD IS ADDED TO THEM (RC1): their own number when they have none, else
    // another number; a number another contact holds stays theirs, said.
    if (!m.newNumber) return { id: m.one.id, name: m.one.name, made: false };
    return { id: m.one.id, name: m.one.name, made: false, note: await numberAdded(businessId, m.one, m.newNumber, onList, said) };
  }
  if (!("none" in m)) return { ask: askOf(m, "contacts", opts.again, opts.idField) };
  if (opts.create === false) return { ask: `Nobody named ${p.name} is in your contacts. Nothing was changed.\n\n${forClaude(`${opts.again} with ${opts.idField} of the one he means.`)}` };
  const w = await addContactWritten(businessId, { name: p.name, ...(p.email ? { email: p.email } : {}), ...(p.phone ? { phone: p.phone } : {}), ...(opts.tags?.length ? { tags: opts.tags } : {}) }, { source: "manual", said });
  if (!w.ok) return { ask: `${p.name} could not be added to your contacts: ${w.refused} Nothing was changed.` };
  return { id: (w as { id: number }).id, name: p.name, made: true };
}

/**
 * WHO HOLDS AN EMAIL OR A NUMBER AMONG HIS CONTACTS (the contact contract's own match, holderOf, contact by contact): every
 * contact on his list that holds it. Nothing is written. A failed read is thrown, never "nobody holds it".
 * Only the contacts that could hold the email or the number given are read (the whole-account reads, 10-23: the same narrowing as
 * personRows, wider than holderOf's compare, by the indexes of migration 0137); holderOf is compared on them, whole, as before, on
 * the same columns (a contact's own number; its other numbers are not among the columns read, as before). In the order the table
 * holds them (ctid), the order the whole read had, so several are named in the same order.
 */
export async function holdersOf(businessId: number, what: { email?: string | null; phone?: string | null }): Promise<Array<{ id: number; name: string; email: string | null; phone: string | null }>> {
  const db = await getDb();
  if (!db) throw new Error("the contacts could not be read");
  const email = (what.email ?? "").trim().toLowerCase(), phone = (what.phone ?? "").trim();
  const could: SQL[] = [];
  if (email) could.push(sql`${coarseSql(customers.email)} = ${coarseOf(email)}`);
  if (phone) could.push(numberNarrowed(phone));
  if (!could.length) return [];
  const rows = await db.select({ id: customers.id, name: customers.name, email: customers.email, phone: customers.phone })
    .from(customers).where(and(eq(customers.businessId, businessId), isNull(customers.deletedAt), isNull(customers.mergedIntoId), or(...could))).orderBy(sql`"customers".ctid`);
  return rows.filter((c) => !!holderOf([c], what))
    .map((c) => ({ id: c.id, name: c.name, email: c.email ?? null, phone: c.phone ?? null }));
}

/**
 * A NUMBER ADDED TO A CONTACT FOUND BY ITS EMAIL (RC1, the owner 10-23: never dropped): their own number when they have none, else one
 * of their other numbers, through the contact's store; a number another contact holds is not added, and that is said. The line said.
 */
export async function numberAdded(businessId: number, c: { id: number; name: string; phone?: string | null; otherPhones?: string[] | null }, phone: string, onList: Array<{ id: number; name: string; email?: string | null; phone?: string | null; otherPhones?: string[] | null }>, said: string): Promise<string> {
  const other = holderOf(onList, { phone }, c.id);
  if (other) return `The number ${phone} is ${other.by.name}'s on file (#${other.by.id}), so it was not added to ${c.name}.`;
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const patch = (c.phone ?? "").trim() ? { otherPhones: [...(c.otherPhones ?? []), phone] } : { phone };
  const w = await CONTACT_STORE.update(businessId, c.id, patch, { said, op: "number" });
  if (!w.ok) return `The number ${phone} was not added to ${c.name}: ${String(w.refused ?? "").split("\n")[0]}`;
  return (c.phone ?? "").trim() ? `${c.name} (#${c.id}) has another number now: ${phone}, beside ${c.phone}.` : `${c.name} (#${c.id}) has the number ${phone} now.`;
}

/**
 * ONE NAME THE RULE COULD NOT TELL APART, ASKED ONCE (Flow 11, the owner's run 10-23: a broker's name printed with two numbers on two
 * listings and the app never asked; 0149). The upload's save records, on a contact it made, the contacts of its whole name matchPerson
 * could not decide by an email or a number (customers.mayBeSameAs). When such a contact comes up in a turn (a deal opened on its listing,
 * a deal's people read), this hands Claude the question to ask him, ONCE: the pair not already answered (merged, mergedIntoId; or kept
 * apart, keptApartFrom), not asked before (sameAskedAt); the ask is stamped on both through the contact's store. His answer is kept as
 * his word: the same person, change_record kind contact op merge (both numbers kept); different people, op update keptApartFrom on both.
 * "" when nothing is to be asked. Typed ids only; no name is read for meaning.
 */
export async function samePersonAsk(businessId: number, contactIds: number[], said: string): Promise<string> {
  const ids = Array.from(new Set(contactIds.filter((x) => Number.isInteger(x) && x > 0)));
  if (!ids.length) return "";
  const db = await getDb();
  if (!db) return "";
  const cols = { id: customers.id, name: customers.name, phone: customers.phone, otherPhones: customers.otherPhones, email: customers.email, mayBeSameAs: customers.mayBeSameAs, keptApartFrom: customers.keptApartFrom, sameAskedAt: customers.sameAskedAt, mergedIntoId: customers.mergedIntoId, deletedAt: customers.deletedAt, namesPrinted: customers.namesPrinted, inboxAskedAt: customers.inboxAskedAt, sharedInbox: customers.sharedInbox };
  const these = await db.select(cols).from(customers).where(and(eq(customers.businessId, businessId), inArray(customers.id, ids)));
  // Either side may hold the fact: the contacts these name, and the contacts that name these.
  const named = Array.from(new Set(these.flatMap((c) => c.mayBeSameAs ?? [])));
  const naming = await db.select(cols).from(customers).where(and(eq(customers.businessId, businessId), sql`${customers.mayBeSameAs} && ${sql.param(ids)}::int[]`));
  const others = named.length ? await db.select(cols).from(customers).where(and(eq(customers.businessId, businessId), inArray(customers.id, named))) : [];
  const byId = new Map([...these, ...naming, ...others].map((c) => [c.id, c] as const));
  const live = (c: (typeof these)[number] | undefined) => !!c && c.mergedIntoId == null && c.deletedAt == null;
  const pairs: Array<[(typeof these)[number], (typeof these)[number]]> = [];
  const seen = new Set<string>();
  for (const a of Array.from(byId.values())) for (const bId of a.mayBeSameAs ?? []) {
    const b = byId.get(bId);
    if (!live(a) || !live(b) || keptApart(a, b!)) continue;
    if (ids.indexOf(a.id) < 0 && ids.indexOf(b!.id) < 0) continue;
    if (a.sameAskedAt && b!.sameAskedAt) continue;
    const k = [a.id, b!.id].sort((x, y) => x - y).join(":");
    if (seen.has(k)) continue;
    seen.add(k);
    pairs.push(a.id < b!.id ? [a, b!] : [b!, a]);
  }
  // ONE EMAIL, SEVERAL NAMES (the owner 10-23, D5): a contact of these whose email was printed with more than one name, not answered and
  // not asked before. Claude reads the names (a nickname or a misprint is one person; different people are a shared inbox) and asks once.
  const inboxes = these.filter((c) => live(c) && (c.namesPrinted ?? []).length > 1 && c.sharedInbox == null && c.inboxAskedAt == null && c.email);
  if (!pairs.length && !inboxes.length) return "";
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const now = new Date().toISOString();
  for (const id of Array.from(new Set(pairs.flatMap(([a, b]) => [a.id, b.id])))) {
    const w = await CONTACT_STORE.update(businessId, id, { sameAskedAt: now }, { said, op: "asked_same" });
    if (!w.ok) console.error(`[samePersonAsk] biz=${businessId} contact ${id}: the ask was not stamped: ${String(w.refused ?? "").split("\n")[0]}`);
  }
  for (const c of inboxes) {
    const w = await CONTACT_STORE.update(businessId, c.id, { inboxAskedAt: now }, { said, op: "asked_inbox" });
    if (!w.ok) console.error(`[samePersonAsk] biz=${businessId} contact ${c.id}: the inbox ask was not stamped: ${String(w.refused ?? "").split("\n")[0]}`);
  }
  const inboxSaid = inboxes.map((c) => `${c.name} (#${c.id}, ${c.email}): the listings print this email with the names ${(c.namesPrinted ?? []).join(", ")}.`).join(" ");
  const inboxAsk = inboxes.length ? `${inboxSaid} Read the names: if they can only be one person (a short name, a misprint), say nothing and set change_record kind contact op update sharedInbox false. Otherwise ask him once, in plain words, whether that email is one person or a shared inbox. One person: op update sharedInbox false. A shared inbox: op update sharedInbox true, then add each other person named as a contact of their own (op add, their name and the same email and company, samePerson false, keptApartFrom naming #${inboxes.length === 1 ? inboxes[0].id : "the inbox contact"}). This is asked only now.` : "";
  if (!pairs.length) return forClaude(inboxAsk);
  const who = (c: (typeof these)[number]) => `${c.name} (#${c.id}${c.phone ? `, ${c.phone}` : ""}${(c.otherPhones ?? []).length ? `, also ${(c.otherPhones ?? []).join(", ")}` : ""}${c.email ? `, ${c.email}` : ""})`;
  return forClaude(`${pairs.map(([a, b]) => `${who(a)} and ${who(b)}`).join("; ")} may be one person: no email or number on file tells them apart. Ask him once, in plain words with each one's number, whether they are the same person. Same: change_record kind contact op merge, targetId the second, into the first (both numbers are kept). Different: change_record kind contact op update on each with keptApartFrom naming the other (stated ["keptApartFrom"]). This is asked only now.${inboxAsk ? ` ${inboxAsk}` : ""}`);
}
