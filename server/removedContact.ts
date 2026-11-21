/**
 * A CONTACT TAKEN OFF THE LIST, AND ITS EMAIL AND NUMBER (Bug 236, the desk's decisions 10-01).
 *
 * Email and number are unique per business in the table. A contact taken off the list keeps
 * both on its own row, with its tags, its note and its visits, for the day it comes back.
 * Nothing is moved anywhere.
 *
 * WHO MAY TAKE AN ADDRESS A REMOVED CONTACT STILL CARRIES depends on the table's own rule:
 *
 *   before migration 0017   the rule counts removed contacts too, so nobody on the list can
 *                           take it. The reply says who holds it (`heldByRemoved`).
 *   after migration 0017    the rule counts only the contacts on the list, so anyone on the
 *                           list can take it. A removed contact that comes back afterwards
 *                           comes back without it, and that is said.
 *
 * Which of the two is in force is read from the database's own catalog (`ruleCountsRemoved`),
 * and only when a removed contact does hold what is wanted, so a statement is never made to
 * fail to find out. Once 0017 has run everywhere that read always answers no.
 *
 * The same exact name as a removed contact brings that contact back with its history.
 *
 * AN OPT-OUT STAYS WITH THE ADDRESS. A removed contact who asked for no email keeps that word
 * when someone on the list is given the same address (`optOutsHeldByRemoved`, server/db.ts).
 */
import { namedExactly } from "./resolver";
import { and, sql } from "drizzle-orm";
import { customers } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { getDb } from "./db";
import { ACCOUNT } from "./entities/horizontal/business";
import { CONTACT } from "./entities/horizontal/contact";
import { rowsOf as contactRows } from "./entities/store";
import { lineKey, sameLine } from "./phoneFormat";
import { hasZone, shownZone } from "./timezone";

type Row = typeof customers.$inferSelect;
/** Was this contact merged into another (and so never brought back by its name)? Reads the typed mark only (mergedIntoId, G3.4). */
export const wasMerged = (c: { mergedIntoId?: number | null }) => c.mergedIntoId != null;
const off = (c: Row) => !!(c as { deletedAt?: Date | null }).deletedAt;
const mail = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const sameNumber = (a: string | null | undefined, b: string | null | undefined) => sameLine(a, b, ENV.twilioPhoneNumber);
/** A name as compared: case and spacing aside. A format, not a reading. */

async function rowsOf(businessId: number): Promise<Row[]> {
  return contactRows<Row>(CONTACT, businessId);
}

/**
 * Does the table's unique rule still count contacts taken off the list? True until migration
 * 0017 has run. Read from the catalog: an index with no condition counts every row. When the
 * catalog cannot be read the answer is yes, the rule as it has always been.
 */
export async function ruleCountsRemoved(): Promise<boolean> {
  try {
    const db = await getDb();
    if (!db) return true;
    const out = await db.execute(sql`select count(*)::int as n from pg_index i join pg_class c on c.oid = i.indexrelid
      where c.relname in ('customers_business_email_uq', 'customers_business_phone_uq') and i.indpred is null`);
    const rows = (Array.isArray(out) ? out : (out as { rows?: unknown[] }).rows ?? []) as Array<{ n: number | string }>;
    return Number(rows[0]?.n ?? 0) > 0;
  } catch {
    return true;
  }
}

export type RemovedHolder = { id: number; name: string | null; holds: "email" | "phone number" };

/** A contact taken off the list who carries this email or this number, whatever the rule; null when none does. */
export async function removedHolding(businessId: number, email: string | null | undefined, phone: string | null | undefined, except?: number): Promise<RemovedHolder | null> {
  const want = mail(email), line = (phone ?? "").trim();
  if (!want && !line) return null;
  const rows = (await rowsOf(businessId)).filter((c) => off(c) && c.id !== except);
  const byEmail = want ? rows.find((c) => mail(c.email) === want) : undefined;
  if (byEmail) return { id: byEmail.id, name: byEmail.name ?? null, holds: "email" };
  // The number as the table compares it (the very same characters) or as one line (Bug 237).
  const byPhone = line ? rows.find((c) => (c.phone ?? "").trim() === line || sameNumber(c.phone, line)) : undefined;
  return byPhone ? { id: byPhone.id, name: byPhone.name ?? null, holds: "phone number" } : null;
}

/**
 * The removed contact that STOPS someone on the list taking this email or number: one holds
 * it and the table's rule still counts removed contacts. Null when it is free to take.
 */
export async function heldByRemoved(businessId: number, email: string | null | undefined, phone: string | null | undefined, except?: number): Promise<RemovedHolder | null> {
  const gone = await removedHolding(businessId, email, phone, except);
  return gone && (await ruleCountsRemoved()) ? gone : null;
}

/** The sentence for an address a removed contact holds: who, and how to get it. */
export const heldByRemovedSay = (gone: RemovedHolder, /** False when adding that name again would NOT bring them back (someone on the list has the name). */ comesBack = true): string =>
  `${gone.name ?? "A contact"} (#${gone.id}), who you took off your list, still has that ${gone.holds}, so nobody else can take it`
  + `${gone.name && comesBack ? `. Adding ${gone.name} again brings that contact back with it` : ""}.`;

/** The words for an opt-out carried over with an address, or "". */
export const optOutsSay = (o: { email: boolean; sms: boolean }): string =>
  o.email && o.sms ? " That email and that number had each been opted out of messages before, and they stay opted out."
    : o.email ? " That email had been opted out of email before, and it stays opted out."
    : o.sms ? " That number had been opted out of texts before, and it stays opted out." : "";

export type Back = {
  email: string | null; phone: string | null;
  /** What it had and comes back without, each with who has it now: "the email a@b.test (Dana Cho has it now)". */
  notBack: string[];
  /** What he said now that was not put on it, each with why. */
  notTaken: string[];
  /** What it had that what he said now took the place of: "the email old@b.test". Kept in its note. */
  replaced: string[];
  /** An address he said now that ANOTHER removed contact had opted out of messages: it comes on opted out. */
  optedOut: { email: boolean; sms: boolean };
};

/** A day as written on his record, in his zone; one written in UTC says so. Format only. Pure. */
export const daySaid = (at: number, tz: string | null | undefined): string =>
  `${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...shownZone(tz) })}${hasZone(tz) && String(tz).trim() === "UTC" ? " (UTC)" : ""}`;

/**
 * Bring a contact back onto the list, with what it had, or with what he says now.
 *
 * - What he says now goes on it, unless someone on the list has it, or a removed contact
 *   holds it and the rule still counts those: then it is not put on, that is said, and the
 *   contact keeps what it had.
 * - What it had and someone on the list has taken since is not put back, and that is said.
 * - What it had and what he says now takes the place of is kept in a line of its note, as a
 *   reopened prospect's replaced number is (Bug 184).
 */
export async function bringBack(businessId: number, id: number, now: { email?: string | null; phone?: string | null } = {}, /** The business's own zone, for the day written in the note. */ tz?: string | null, /** A line to add to its note as it comes back (an enquiry's), made from what came back. */ alsoNote?: (back: Back) => string): Promise<Back> {
  const all = await rowsOf(businessId);
  const c = all.find((x) => x.id === id);
  if (!c) throw new Error("That customer is gone.");
  const live = all.filter((x) => x.id !== id && !off(x));
  const gone = all.filter((x) => x.id !== id && off(x));
  const counts = gone.length ? await ruleCountsRemoved() : false;
  const who = (x: Row) => `${x.name ?? "another contact"} (#${x.id})`;

  const notBack: string[] = [], notTaken: string[] = [], replaced: string[] = [];
  const settle = (label: "email" | "number", had: string | null, said: string | null, same: (a: string | null | undefined, b: string) => boolean): string | null => {
    const holderOf = (v: string) => live.find((x) => same(label === "email" ? x.email : x.phone, v));
    const removedHolderOf = (v: string) => (counts ? gone.find((x) => same(label === "email" ? x.email : x.phone, v)) : undefined);
    let take = had;
    if (said && !(had && same(had, said))) {
      const h = holderOf(said), g = h ? undefined : removedHolderOf(said);
      if (h) notTaken.push(`the ${label} ${said} (${who(h)} has it)`);
      else if (g) notTaken.push(`the ${label} ${said} (${who(g)}, who you took off your list, still has it)`);
      else { if (had) replaced.push(`the ${label} ${had}`); take = said; }
    }
    if (take && take === had) {
      const h = holderOf(take);
      if (h) { notBack.push(`the ${label} ${take} (${who(h)} has it now)`); take = null; }
    }
    return take;
  };
  const email = settle("email", mail(c.email) || null, mail(now.email) || null, (a, b) => mail(a) === b);
  const phone = settle("number", (c.phone ?? "").trim() || null, (now.phone ?? "").trim() || null, (a, b) => (a ?? "").trim() === b || sameNumber(a, b));

  // The day in the business's own zone (the reader, 10-01: it was the server's).
  const day = daySaid(Date.now(), tz);
  const kept = replaced.length ? `Before ${day}: ${replaced.join(" and ")}.` : "";
  const notes = kept ? [c.notes, kept].filter(Boolean).join("\n") : c.notes;
  // AN OPT-OUT STAYS WITH THE ADDRESS (the same reader): an address he says now that another
  // removed contact had opted out comes onto this contact opted out. Its own choice is its own.
  const tookEmail = !!email && email !== (mail(c.email) || null), tookPhone = !!phone && phone !== ((c.phone ?? "").trim() || null);
  const optedOut = {
    email: tookEmail && gone.some((x) => mail(x.email) === email && x.optInEmail === false),
    sms: tookPhone && gone.some((x) => sameNumber(x.phone, phone) && x.optInSms === false),
  };
  // Through its store (G3.4): one write, logged as the bringing back, with the note it comes back with. A none is no value
  // stated unless named in `clear` (L118: removedAt: null alone said Done and left them off the list), so the write names what
  // it takes off: the removal, and an email or number it comes back without (said in backSay).
  const back: Back = { email, phone, notBack, notTaken, replaced, optedOut };
  const noted = alsoNote ? [notes, alsoNote(back)].filter(Boolean).join("\n") : notes;
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const w = await CONTACT_STORE.update(businessId, id, {
    removedAt: null, email, phone, ...(kept || alsoNote ? { notes: noted || null } : {}), ...(optedOut.email ? { optInEmail: false } : {}), ...(optedOut.sms ? { optInSms: false } : {}),
  }, { domain: true, op: "restore", clear: ["removedAt", ...(email ? [] : ["email"]), ...(phone ? [] : ["phone"])] });
  if (!w.ok) throw new Error(w.refused);
  return back;
}

/** What a contact came back without, in one or two sentences; "" when it came back whole. */
export function backSay(back: Back): string {
  return [
    back.notBack.length ? ` Not put back: ${back.notBack.join(" and ")}.` : "",
    back.notTaken.length ? ` Not put on: ${back.notTaken.join(" and ")}.` : "",
    back.replaced.length ? ` It had ${back.replaced.join(" and ")} before; that is kept in its note.` : "",
    optOutsSay(back.optedOut),
  ].join("");
}

/**
 * A PERSON HE TOOK OFF HIS LIST ENQUIRES AGAIN (Bug 263, the desk's decision 10-01). An enquiry
 * form, the site's chat or a lead with the same exact name AND the same email or number as a
 * removed contact is that person: the contact is brought back with its history, and a line on
 * its note says they enquired again and when. It used to add nobody (the table refused the
 * address), and after migration 0017 it would have added a second contact with no history.
 * A different name, or a name with neither the email nor the number, is not them: null, and
 * the caller adds a contact as before. Returns the contact's id when one came back.
 */
export async function enquiredAgain(
  businessId: number, who: { name?: string | null; email?: string | null; phone?: string | null },
  /** WHEN they enquired. A stored enquiry read again later (the reconcile pass) is passed its own time, never now. */
  at: Date | string = new Date(),
): Promise<number | null> {
  const name = who.name ?? "", email = mail(who.email), phone = (who.phone ?? "").trim();
  if (!name || (!email && !phone)) return null;
  const db = await getDb();
  if (!db) return null;
  const all = await rowsOf(businessId);
  const when = new Date(at).getTime();
  const removedAt = (c: Row) => new Date((c as { deletedAt?: Date | null }).deletedAt as Date).getTime();
  const [gone] = all
    .filter((c) => off(c) && namedExactly([c], (x) => x.name, name).length > 0 && ((!!email && mail(c.email) === email) || (!!phone && sameNumber(c.phone, phone))))
    // ONLY AN ENQUIRY MADE AFTER HE TOOK THEM OFF (the third read, 10-01). The pass that goes
    // back over the last three days' enquiries read the same old one again, and a contact he
    // had just removed came back by itself with "enquired again", when they had not.
    .filter((c) => Number.isFinite(when) && when > removedAt(c))
    .sort((x, y) => removedAt(y) - removedAt(x));
  if (!gone) return null;
  // Someone ON the list has that email or number now: it is theirs, and this is not brought
  // back over them (it came back with no way to reach it, or as a second contact of one name).
  const live = all.filter((c) => !off(c));
  if (live.some((c) => (!!email && mail(c.email) === email) || (!!phone && sameNumber(c.phone, phone)))) return null;
  // UNREADABLE, THE DAY WRITTEN ON HIS RECORD IS UTC'S AND SAYS SO (the build lane, row N11, 10-11): it was Pacific's, unsaid.
  const biz = await ACCOUNT.first(businessId).catch((e: unknown) => {
    console.error(`[removed contact] biz=${businessId}: the zone could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { timezone: "UTC" };
  });
  // With what they gave now: an enquiry found by its number that carries a new email keeps the email. One write, with
  // the line on its note that they enquired again (G3.4: it was a second, unlogged write).
  const day = daySaid(when, biz?.timezone);
  await bringBack(businessId, gone.id, { ...(email ? { email } : {}), ...(phone ? { phone } : {}) }, biz?.timezone,
    (back) => `Enquired again on ${day}; back on the list.${backSay({ ...back, replaced: [] })}`);
  return gone.id;
}

/**
 * WAS THE PERSON WITH THIS EMAIL OR NUMBER TAKEN OFF THE LIST AFTER THIS ENQUIRY WAS MADE? Then
 * the enquiry is one he has already dealt with by removing them: read again later, it adds
 * nobody (the third read, 10-01: after migration 0017 the pass that goes back over the last
 * three days' enquiries would have added the removed person again as a new contact).
 */
export async function removedSinceEnquiry(businessId: number, who: { email?: string | null; phone?: string | null }, at: Date | string): Promise<boolean> {
  const email = mail(who.email), phone = (who.phone ?? "").trim(), when = new Date(at).getTime();
  if ((!email && !phone) || !Number.isFinite(when)) return false;
  return (await rowsOf(businessId)).some((c) => off(c)
    && ((!!email && mail(c.email) === email) || (!!phone && sameNumber(c.phone, phone)))
    && new Date((c as { deletedAt?: Date | null }).deletedAt as Date).getTime() >= when);
}

/**
 * The emails and the numbers (as one line each, lineKey) that contacts taken off the list
 * carry. For a spreadsheet import: a person he removed does not come back through a file, with
 * no history and opted in again (the reader, 10-01). Before migration 0017 the table refused
 * such a row; after it nothing would.
 */
export async function removedAddresses(businessId: number): Promise<{ emails: Set<string>; lines: Set<string> }> {
  const rows = (await rowsOf(businessId)).filter(off);
  return {
    emails: new Set(rows.map((c) => mail(c.email)).filter(Boolean)),
    lines: new Set(rows.map((c) => lineKey(c.phone, ENV.twilioPhoneNumber) || (c.phone ?? "").trim()).filter(Boolean)),
  };
}

/** The contacts taken off the list whose name is exactly this one, whole, as stored (resolver.ts namedExactly); newest removal first. */
export async function removedNamed(businessId: number, name: string): Promise<Row[]> {
  if (!name) return [];
  // A contact MERGED into another is not brought back by its name: that person is the kept contact (rule 5, 10-15).
  return namedExactly((await rowsOf(businessId)).filter((c) => off(c) && !wasMerged(c)), (c) => c.name, name)
    .sort((a, b) => new Date((b as { deletedAt?: Date | null }).deletedAt as Date).getTime() - new Date((a as { deletedAt?: Date | null }).deletedAt as Date).getTime());
}
