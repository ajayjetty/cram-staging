/**
 * WHO MAY BE WRITTEN TO, READ SO THAT A FAILED READ IS NEVER "NOBODY HAS OPTED OUT" (the desk, 10-10).
 *
 * A contact's "no" is kept on their own row (optInEmail, optInSms). Every path that sends, texts
 * or queues something to a person reads those rows first. The everyday reader of the list
 * (getCustomersByBusinessId) answers with an empty list when there is no database, and many
 * callers turned a failed read into an empty list themselves; to a send, an empty list reads as
 * "nobody has asked to be stopped". A path that decides who may be written to reads through
 * here instead: this throws, the path refuses, and the person is told the opt-outs could not be
 * read.
 */
import { customers } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { CONTACT } from "./entities/horizontal/contact";
import { rowsOf } from "./entities/store";

type Contact = typeof customers.$inferSelect;
import { lineKey } from "./phoneFormat";

/** What a refused send says, after its own "Nothing was sent" or "Not sent". */
export const OPT_OUTS_NOT_READ = "who has asked not to be contacted could not be read just now";

/** His contacts on the list, each with their opt-outs. Throws when they cannot be read. */
export async function contactsForSending(businessId: number) {
  // Someone taken off the list is off it here too, as in getCustomersByBusinessId.
  return rowsOf<Contact>(CONTACT, businessId, { notStated: ["removedAt"] });
}

/** Every contact row of his, those taken off the list included. A STOP is written on each row that carries the number, so the "no" stays with it if they are added again. Throws when they cannot be read. */
export async function everyContactRow(businessId: number) {
  return rowsOf<Contact>(CONTACT, businessId);
}

/** An address in the one form it is compared in: no capitals, no spaces around it. */
const addressKey = (v: unknown): string => (typeof v === "string" ? v : "").trim().toLowerCase();

/**
 * Everyone who asked this business to stop, on his list OR taken off it, to take away from a list
 * of people already picked. An address is compared without its capitals and spaces, a number as
 * one line however it was typed (brackets, dashes, a plus sign; server/phoneFormat.ts), so neither
 * gets through for the way it was written. Throws when it cannot be read: an empty answer here
 * would mean "nobody has", and the caller would write to everyone.
 */
export async function optedOut(businessId: number): Promise<{ hasEmail(v: unknown): boolean; hasLine(v: unknown): boolean }> {
  // Read through the contact's store (G3.7 on G3.4): its typed "no" for each channel, in SQL; the store throws when it
  // cannot read, and a refusal of the filter is thrown too, never taken as "nobody has".
  const { CONTACT_STORE } = await import("./entities/horizontal");
  const noEmail = await CONTACT_STORE.find(businessId, { optInEmail: false });
  const noTexts = await CONTACT_STORE.find(businessId, { optInSms: false });
  if (!Array.isArray(noEmail)) throw new Error(noEmail.refused);
  if (!Array.isArray(noTexts)) throw new Error(noTexts.refused);
  const emails = new Set<string>(), lines = new Set<string>();
  for (const c of noEmail) if (addressKey(c.facts.email)) emails.add(addressKey(c.facts.email));
  for (const c of noTexts) {
    const k = lineKey(c.facts.phone as string | null | undefined, ENV.twilioPhoneNumber);
    if (k) lines.add(k);
  }
  return {
    hasEmail: (v) => emails.has(addressKey(v)),
    hasLine: (v) => { const k = lineKey(v, ENV.twilioPhoneNumber); return !!k && lines.has(k); },
  };
}

/** One line in our log each time a send is refused because the opt-outs could not be read, so it can be found afterwards. */
export function logOptOutsNotRead(where: string, businessId: number, e: unknown): void {
  console.error(`[opt-outs] biz=${businessId} ${where}: who has opted out could not be read, so NOTHING WAS SENT: ${(e as Error)?.message ?? String(e)}`);
}
